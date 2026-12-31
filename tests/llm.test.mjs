import assert from 'node:assert/strict'
import test from 'node:test'
import { createLlmClient, testLlmConnection, toolRequestRejected } from '../src/lib/llmClient.ts'
import { generateLlmImages } from '../src/lib/llmImages.ts'
import { geminiParts, imageDataUrl, imageMessageContent, parseRasterImage } from '../src/lib/images.ts'
import { getLlmConnection, listLlmModels, switchLlmProvider } from '../src/lib/llmSettings.ts'
import { restoreSessions } from '../src/lib/sessions.ts'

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
