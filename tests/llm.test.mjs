import assert from 'node:assert/strict'
import test from 'node:test'
import { createLlmClient, readLlmUsage, testLlmConnection, toolRequestRejected } from '../src/lib/llmClient.ts'
import { generateLlmImages } from '../src/lib/llmImages.ts'
import { geminiParts, imageDataUrl, imageMessageContent, parseRasterImage } from '../src/lib/images.ts'
import { getLlmConnection, listLlmModels, switchLlmProvider } from '../src/lib/llmSettings.ts'
import { restoreSessions } from '../src/lib/sessions.ts'
import { getRoleModel, getWorkflow, planLlmTask, suggestLlmFollowups } from '../src/lib/llmWorkflow.ts'
import { getResponseStatus, summarizeUsage } from '../src/lib/llmUsage.ts'

const settings = {
  provider: 'openai', apiKey: 'fixture', model: 'gpt-4o-mini', baseUrl: '', llmStreaming: true,
}
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aYz0AAAAASUVORK5CYII='
const image = { mimeType: 'image/png', base64: png }

test('switching providers restores model IDs and clears the active key', () => {
  const gemini = switchLlmProvider({ ...settings, model: 'gpt-5-mini' }, 'gemini')
  const openai = switchLlmProvider({ ...gemini, apiKey: 'other-key' }, 'openai')
  assert.equal(openai.model, 'gpt-5-mini')
  assert.equal(openai.apiKey, '')
  assert.equal(getLlmConnection({ ...settings, provider: 'custom', baseUrl: 'https://example.test/api/v2/chat/completions/' }).baseUrl,
    'https://example.test/api/v2')
})

test('Gemini discovers paged model IDs on the selected API version', async t => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/v1/models')
    assert.equal(options.headers['x-goog-api-key'], 'fixture')
    assert.equal(options.redirect, 'error')
    if (!url.searchParams.has('pageToken')) return Response.json({
      models: [{ name: 'models/gemini-text', supportedGenerationMethods: ['generateContent'] }],
      nextPageToken: 'next',
    })
    assert.equal(url.searchParams.get('pageToken'), 'next')
    return Response.json({ models: [
      { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embed', supportedGenerationMethods: ['embedContent'] },
    ] })
  })
  const gemini = { ...settings, provider: 'gemini', geminiApiVersion: 'v1', model: 'gemini-text' }
  assert.deepEqual(await listLlmModels(gemini), ['gemini-text'])
  assert.deepEqual(await listLlmModels(gemini, undefined, true), ['gemini-3.1-flash-image'])
  assert.equal(fetchMock.mock.callCount(), 4)
})

test('text probe retries explicit stream incompatibility and propagates quota errors', async t => {
  const requests = []
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(JSON.parse(options.body))
    if (requests.length === 1) return Response.json({ error: { message: 'Streaming is unsupported' } }, { status: 400 })
    return Response.json({ choices: [{ message: { content: 'OK' } }] })
  })
  assert.match(await testLlmConnection(settings), /streaming off/)
  assert.deepEqual(requests.map(body => body.stream), [true, false])
  fetchMock.mock.mockImplementation(async () => Response.json({ error: { message: 'Rate limit' } }, { status: 429 }))
  await assert.rejects(testLlmConnection(settings), /quota/)
  assert.equal(fetchMock.mock.callCount(), 3)
})

test('Chat Completions adapts an explicitly rejected instruction role', async t => {
  const roles = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body)
    roles.push(body.messages[0].role)
    return roles.length === 1 ?
      Response.json({ error: { message: "Unsupported value: messages[0].role does not support 'system' with this model" } }, { status: 400 }) :
      Response.json({ choices: [{ message: { content: 'Hello' } }] })
  })
  const client = createLlmClient({ ...settings, llmStreaming: false })
  assert.equal(await client.generate({ messages: [{ role: 'system', content: 'Instructions' }] }), 'Hello')
  assert.deepEqual(roles, ['system', 'developer'])
})

test('Responses reads text deltas and fails visibly on an output limit', async t => {
  const events = [
    { type: 'response.output_text.delta', delta: 'Part' },
    { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } },
  ]
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(JSON.parse(options.body).store, false)
    return new Response(events.map(item => `data: ${JSON.stringify(item)}\r\n\r\n`).join(''), {
      headers: { 'content-type': 'text/event-stream' },
    })
  })
  const tokens = []
  const client = createLlmClient({ ...settings, openaiApiMode: 'responses' })
  await assert.rejects(client.generate({ input: 'Hello' }, text => tokens.push(text)), /output token limit/)
  assert.deepEqual(tokens, ['Part'])
})

test('MCP compatibility fallback does not swallow tool continuation errors', async () => {
  const unsupported = () => Response.json({ error: { message: 'This model does not support tools' } }, { status: 400 })
  assert.equal(await toolRequestRejected(unsupported(), true), true)
  await assert.rejects(toolRequestRejected(unsupported(), false), /does not support tools/)
  await assert.rejects(toolRequestRejected(Response.json({ error: { message: 'Missing thought signature for function call' } },
    { status: 400 }), true), /Missing thought signature/)
})

test('vision sends only supported raster image data in each provider format', () => {
  assert.deepEqual(parseRasterImage(png), image)
  assert.equal(parseRasterImage(btoa('<svg onload="alert(1)"></svg>')), undefined)
  assert.deepEqual(geminiParts('Read it', [image])[1], { inlineData: { mimeType: 'image/png', data: png } })
  assert.deepEqual(imageMessageContent('chat', 'Read it', [image])[1],
    { type: 'image_url', image_url: { url: imageDataUrl(image) } })
  assert.deepEqual(imageMessageContent('responses', 'Read it', [image])[1],
    { type: 'input_image', image_url: imageDataUrl(image), detail: 'auto' })
})

test('OpenAI image generation and reference edits use the dedicated model and endpoints', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options })
    return Response.json({ data: [{ b64_json: png }] })
  })
  const configured = { ...settings, imageModelsByProvider: { openai: 'gpt-image-fixture' } }
  assert.deepEqual(await generateLlmImages(configured, 'New image', []), { images: [image], model: 'gpt-image-fixture' })
  assert.deepEqual(JSON.parse(calls[0].body), { model: 'gpt-image-fixture', prompt: 'New image' })
  assert.match(calls[0].url, /\/images\/generations$/)
  assert.deepEqual((await generateLlmImages(configured, 'Edit it', [image])).images, [image])
  assert.match(calls[1].url, /\/images\/edits$/)
  assert.equal(calls[1].body.get('image[]').type, 'image/png')
  assert.equal(calls[1].headers['Content-Type'], undefined)
})

test('Gemini image output keeps the final image and skips thought parts', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-image-fixture:generateContent')
    assert.deepEqual(body.generationConfig.responseModalities, ['TEXT', 'IMAGE'])
    assert.deepEqual(body.contents[0].parts, geminiParts('Edit it', [image]))
    return Response.json({ candidates: [{ content: { parts: [
      { thought: true, inlineData: { data: png } },
      { inlineData: { data: png } },
    ] } }] })
  })
  const configured = { ...settings, provider: 'gemini', imageModelsByProvider: { gemini: 'models/gemini-image-fixture' } }
  assert.deepEqual((await generateLlmImages(configured, 'Edit it', [image])).images, [image])
})

test('restored sessions retain valid image assets and discard invalid image data', () => {
  const artifact = { id: 'image', title: 'Image', filename: 'image.png', category: 'image', markdown: '', image }
  const attachments = [
    { id: 'valid', name: 'valid.png', image },
    { id: 'invalid', name: 'invalid.svg', image: { mimeType: 'image/svg+xml', base64: png } },
  ]
  const [restored] = restoreSessions([{
    id: 'task', title: 'Image test', updatedAt: 1, artifacts: [artifact],
    messages: [{ id: 'message', role: 'user', content: 'Read the image', attachments }],
  }])
  assert.deepEqual(restored.artifacts, [artifact])
  assert.deepEqual(restored.messages[0].attachments[0].image, image)
  assert.equal(restored.messages[0].attachments[1].image, undefined)
})

test('planning and suggestion models use the current provider and roles are opt-in', () => {
  assert.equal(getWorkflow(settings), undefined)
  const routed = { ...settings, workflowByProvider: { openai: { enabled: true, plannerModel: ' planner-fixture ' } } }
  assert.equal(getRoleModel(routed, 'plannerModel'), 'planner-fixture')
  assert.equal(getRoleModel(routed, 'suggestionsModel'), 'gpt-4o-mini')
  assert.equal(getWorkflow(switchLlmProvider(routed, 'gemini')), undefined)
  assert.equal(getWorkflow({ ...routed, provider: 'builtin' }), undefined)
})

test('planning sends a stable catalog and rejects tool IDs outside it', async t => {
  const bodies = []
  const configured = { ...settings, openaiApiMode: 'responses', workflowByProvider: {
    openai: { enabled: true, plannerModel: 'planner-fixture' },
  } }
  let chosen = 'analytics'
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    const body = JSON.parse(options.body)
    assert.equal(body.model, 'planner-fixture')
    assert.equal(body.store, false)
    assert.equal(body.stream, false)
    assert.equal(body.tools, undefined)
    bodies.push(body)
    return Response.json({
      status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text',
        text: JSON.stringify({ steps: ['Analyze the dataset'], tools: [chosen] }),
      }] }], usage: { input_tokens: 1100, input_tokens_details: { cached_tokens: 1024 } },
    })
  })
  const input = {
    mode: 'dashboard', prompt: 'Build a dashboard', history: [], attachments: [],
    tools: [{ id: 'web', description: 'Fetch context' }, { id: 'analytics', description: 'Analyze numbers' }],
  }
  const result = await planLlmTask(configured, input)
  assert.deepEqual(result.tools, new Set(['analytics']))
  assert.equal(result.usage.cachedInputTokens, 1024)
  await planLlmTask(configured, { ...input, tools: input.tools.slice().reverse(), prompt: 'Plot the dataset' })
  assert.equal(bodies[0].input[0].role, 'developer')
  assert.deepEqual(bodies[0].input[0], bodies[1].input[0])
  assert.deepEqual(JSON.parse(bodies[0].input[1].content).tools, JSON.parse(bodies[1].input[1].content).tools)
  chosen = 'unregistered-tool'
  await assert.rejects(planLlmTask(configured, input), /invalid/)
})

test('follow-up suggestions use the configured model and accept an empty suggestion list', async t => {
  const configured = { ...settings, provider: 'gemini', geminiApiVersion: 'v1', workflowByProvider: {
    gemini: { enabled: true, suggestionsModel: 'models/quick-fixture' },
  } }
  let items = ['เพิ่มกราฟรายเดือน', 'เพิ่มกราฟรายเดือน']
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1/models/quick-fixture:generateContent')
    const body = JSON.parse(options.body)
    assert.ok(body.systemInstruction.parts[0].text.includes('data'))
    assert.equal(body.tools, undefined)
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ suggestions: items }) }] } }],
      usageMetadata: { promptTokenCount: 1200, cachedContentTokenCount: 1024 } })
  })
  const input = { prompt: 'สรุปยอดขาย', summary: 'ยอดขายเพิ่มขึ้น 5%' }
  assert.deepEqual((await suggestLlmFollowups(configured, input)).items, ['เพิ่มกราฟรายเดือน'])
  items = []
  assert.deepEqual((await suggestLlmFollowups(configured, input)).items, [])
})

test('OpenAI streaming reports cached input tokens once from the usage event', async t => {
  const events = [
    { choices: [{ delta: { content: 'Reported' } }] },
    { choices: [], usage: { prompt_tokens: 1024, prompt_tokens_details: { cached_tokens: 0 } } },
  ]
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(JSON.parse(options.body).stream_options.include_usage, true)
    return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    })
  })
  const reports = []
  await createLlmClient(settings).generate({ messages: [{ role: 'user', content: 'Text' }] }, undefined, undefined,
    report => reports.push(report))
  assert.deepEqual(reports, [{ inputTokens: 1024, cachedInputTokens: 0 }])
  assert.equal(readLlmUsage('gemini', { candidates: [] }), undefined)
})

test('usage totals preserve provider counts, omit missing values, and avoid double-counting breakdowns', () => {
  const gemini = readLlmUsage('gemini', { usageMetadata: {
    promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 5,
    toolUsePromptTokenCount: 3, thoughtsTokenCount: 12, totalTokenCount: 120,
  } })
  const images = readLlmUsage('images', { usage: { input_tokens: 10, output_tokens: 0 } })
  assert.deepEqual(gemini, {
    inputTokens: 100, outputTokens: 5, totalTokens: 120, cachedInputTokens: 40, reasoningTokens: 12, toolInputTokens: 3,
  })
  assert.deepEqual(images, { inputTokens: 10, outputTokens: 0 })
  const totals = summarizeUsage([{ usage: gemini }, { usage: images }, {}])
  assert.deepEqual(totals.totalTokens, { tokens: 120, reported: 1 })
  assert.deepEqual(totals.outputTokens, { tokens: 5, reported: 2 })
  assert.deepEqual(totals.cachedInputTokens, { tokens: 40, reported: 1 })
  assert.equal(readLlmUsage('chat', { usage: { prompt_tokens: -1, total_tokens: '5' } }), undefined)
  assert.equal(getResponseStatus('responses', { response: { status: 'incomplete' } }), 'incomplete')
  assert.equal(getResponseStatus('gemini', { candidates: [{ finishReason: 'MALFORMED_FUNCTION_CALL' }] }), 'incomplete')
})
