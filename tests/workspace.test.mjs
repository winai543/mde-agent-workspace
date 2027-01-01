import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreSessions } from '../src/lib/sessions.ts'
import {
  SessionRunRegistry,
  cancelRemoteJob,
  checkWorkerHealth,
  pollRemoteJob,
  submitRemoteJob,
} from '../src/lib/backgroundRunner.ts'
import { matchBuiltinScenario, STARTER_TASKS } from '../src/lib/scenarios.ts'
import {
  DEFAULT_BROWSER_MCP_ID,
  clearMcpSessionCache,
  discoverExternalMcpServer,
  executeMcpTool,
  exportMcpServersJson,
  getActiveMcpTools,
  getBuiltinMcpServers,
  getMcpPrompt,
  loadMcpServers,
  parseMcpServersJson,
  parseMcpServersJsonDetailed,
  pingExternalMcpServer,
  readMcpResource,
  saveMcpServers,
} from '../src/lib/mcpRegistry.ts'

test('every starter produces a document and explicit mode wins over keywords', () => {
  const categories = STARTER_TASKS.map(({ prompt, mode }) => {
    const scenario = matchBuiltinScenario(prompt, mode)
    assert.ok(scenario.artifactMarkdown.trim())
    return scenario.category
  })
  assert.deepEqual(categories, ['dashboard', 'presentation', 'architecture', 'demo', 'email'])
  assert.equal(matchBuiltinScenario('sales dashboard', 'email').category, 'email')
  assert.equal(matchBuiltinScenario('sales dashboard', 'auto').category, 'dashboard')
})

test('reload preserves edits, skips broken and duplicate records and releases interrupted tasks', () => {
  const session = {
    id: '1', title: 'Draft', updatedAt: 123, status: 'running',
    messages: [{ id: 'm', role: 'assistant', content: '', isStreaming: true,
      steps: [{ title: 'Write', status: 'running' }] }],
    artifacts: ['executive-sales-dashboard.md', 'release-v2-email.md'].map(filename =>
      ({ id: filename, title: 'Edited', markdown: 'My edits', filename })),
  }
  const restored = restoreSessions([null, {}, session, session])
  assert.equal(restored.length, 1)
  assert.deepEqual(restored[0].artifacts, session.artifacts)
  assert.equal(restored[0].status, 'error')
  assert.equal(restored[0].messages[0].isStreaming, false)
  assert.equal(restored[0].messages[0].steps[0].status, 'error')
})

test('data analysis ignores blank fields and keeps real zeroes', async () => {
  const analytics = getBuiltinMcpServers().find(s => s.id === 'data-analytics-mcp')
  const result = await executeMcpTool(analytics, 'analyze_dataset', { values: '0, ,3,6,' })
  assert.equal(result.data.count, 3)
  assert.equal(result.data.avg, 3)
})

test('credentialed MCP servers are excluded from local storage', t => {
  let saved
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { setItem: (_, value) => { saved = JSON.parse(value) } },
  })
  t.after(() => { delete globalThis.localStorage })
  const [server] = parseMcpServersJson('{"mcpServers":{"example":{"url":"https://example.org/mcp"}}}')
  server.kind = 'external'
  saveMcpServers([server, { ...server, headers: { Authorization: 'private' } },
    { ...server, url: server.url + '?key=private' }])
  assert.deepEqual(saved, [{ kind: 'external', name: 'example', url: server.url }])
  assert.equal(getActiveMcpTools([{ ...server, enabled: true, status: 'disconnected' }]).length, 0)
})

test('MCP handshake, session header, split SSE and tool execution errors', async t => {
  const methods = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { method, id } = JSON.parse(options.body)
    methods.push(method)
    if (method === 'initialize') {
      return Response.json({ id, result: {} }, { headers: { 'mcp-session-id': 'session' } })
    }
    assert.equal(options.headers['mcp-session-id'], 'session')
    if (method === 'notifications/initialized') {
      assert.equal(id, undefined)
      return new Response(null, { status: 202 })
    }
    if (method === 'tools/call') return Response.json({ id, result: { isError: true, content: [] } })
    const message = JSON.stringify({ id, result: { tools: [{ name: 'lookup' }] } })
    const stream = new ReadableStream({ start(controller) {
      for (const part of ['data: {"id":-1,"result":{}}\r\n\r\nda', 'ta: ' + message + '\r\n\r\n']) {
        controller.enqueue(new TextEncoder().encode(part))
      }
    } })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  })
  const url = 'https://example.org/mcp'
  const result = await discoverExternalMcpServer(url)
  assert.equal(result.tools[0].name, 'lookup')
  const call = await executeMcpTool({ kind: 'external', url }, 'lookup', {})
  assert.equal(call.ok, false)
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list',
    'initialize', 'notifications/initialized', 'tools/call'])
})

test('MCP session reuse, 404 session recovery, pagination, resources, prompts, and ping', async t => {
  clearMcpSessionCache()
  t.after(() => clearMcpSessionCache())

  const calls = []
  let sessionCounter = 0
  let expireNextCall = false

  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { method, id, params } = JSON.parse(options.body)
    calls.push({ method, session: options.headers['mcp-session-id'], version: options.headers['MCP-Protocol-Version'] })

    if (method === 'initialize') {
      sessionCounter++
      return Response.json(
        {
          id,
          result: {
            protocolVersion: '2025-03-26',
            serverInfo: { name: 'demo-mcp', version: '1.2.3' },
            capabilities: { tools: {}, resources: {}, prompts: {} },
            instructions: 'Use read-only tools first.',
          },
        },
        { headers: { 'mcp-session-id': `sess-${sessionCounter}` } },
      )
    }

    if (method === 'notifications/initialized') {
      return new Response(null, { status: 202 })
    }

    if (expireNextCall) {
      expireNextCall = false
      return new Response(null, { status: 404 })
    }

    if (method === 'tools/list') {
      if (!params?.cursor) {
        return Response.json({
          id,
          result: {
            tools: [{ name: 'tool_a', description: 'First', annotations: { readOnlyHint: true } }],
            nextCursor: 'page-2',
          },
        })
      }
      return Response.json({
        id,
        result: { tools: [{ name: 'tool_b', description: 'Second' }] },
      })
    }

    if (method === 'resources/list') {
      return Response.json({
        id,
        result: { resources: [{ uri: 'demo://doc/1', name: 'Doc 1', mimeType: 'text/plain' }] },
      })
    }

    if (method === 'prompts/list') {
      return Response.json({
        id,
        result: { prompts: [{ name: 'summarize', arguments: [{ name: 'topic', required: true }] }] },
      })
    }

    if (method === 'resources/read') {
      return Response.json({
        id,
        result: { contents: [{ uri: params.uri, mimeType: 'text/plain', text: 'Resource body' }] },
      })
    }

    if (method === 'prompts/get') {
      return Response.json({
        id,
        result: { messages: [{ role: 'user', content: { type: 'text', text: `Summarize ${params.arguments.topic}` } }] },
      })
    }

    if (method === 'ping') {
      return Response.json({ id, result: {} })
    }

    if (method === 'tools/call') {
      return Response.json({ id, result: { content: [{ type: 'text', text: 'ok' }] } })
    }

    throw new Error(`Unexpected method ${method}`)
  })

  const url = 'https://demo.example.org/mcp'
  const discovery = await discoverExternalMcpServer(url, {}, { serverId: 'ext-demo' })
  assert.equal(discovery.ok, true)
  assert.deepEqual(discovery.tools.map(x => x.name), ['tool_a', 'tool_b'])
  assert.equal(discovery.tools[0].annotations?.readOnlyHint, true)
  assert.equal(discovery.resources.length, 1)
  assert.equal(discovery.prompts.length, 1)
  assert.equal(discovery.instructions, 'Use read-only tools first.')

  const server = { id: 'ext-demo', name: 'Demo', kind: 'external', url, enabled: true, status: 'connected', tools: discovery.tools }

  // Reuses cached session without re-initializing
  const pingRes = await pingExternalMcpServer(server)
  assert.equal(pingRes.ok, true)

  const resRead = await readMcpResource(server, 'demo://doc/1')
  assert.equal(resRead.ok, true)
  assert.equal(resRead.content, 'Resource body')

  const promptRes = await getMcpPrompt(server, 'summarize', { topic: 'Q4' })
  assert.equal(promptRes.ok, true)
  assert.equal(promptRes.combinedText, 'Summarize Q4')

  // Simulate expired session (HTTP 404) -> auto re-initializes and succeeds
  expireNextCall = true
  const toolRes = await executeMcpTool(server, 'tool_a', {})
  assert.equal(toolRes.ok, true)
  assert.equal(toolRes.content, 'ok')
  assert.equal(sessionCounter, 2)
  assert.equal(calls.find(c => c.method === 'ping')?.version, '2025-03-26')
})

test('per-tool disable, qualifiedName deduplication, stdio config warning, and redacted export', async () => {
  const builtins = getBuiltinMcpServers()
  const memServer = builtins.find(s => s.id === 'workspace-memory-mcp')
  assert.ok(memServer.tools.some(t => t.name === 'memory_delete_fact'))

  const disabled = getActiveMcpTools([{ ...memServer, disabledTools: ['memory_delete_fact'] }])
  assert.equal(disabled.some(t => t.tool.name === 'memory_delete_fact'), false)

  // Long colliding tool names get deduplicated within 64 chars
  const longToolA = { name: 'a'.repeat(55) + '_one', description: 'A', inputSchema: { type: 'object', properties: {} } }
  const longToolB = { name: 'a'.repeat(55) + '_two', description: 'B', inputSchema: { type: 'object', properties: {} } }
  const activeLong = getActiveMcpTools([
    { id: 'very_long_server_id', name: 'Long', description: '', kind: 'external', enabled: true, status: 'connected', tools: [longToolA, longToolB], addedAt: 0 },
  ])
  assert.equal(activeLong.length, 2)
  assert.notEqual(activeLong[0].qualifiedName, activeLong[1].qualifiedName)
  assert.ok(activeLong.every(x => x.qualifiedName.length <= 64))

  // Detailed JSON parser separates stdio commands from valid HTTP endpoints
  const parsed = parseMcpServersJsonDetailed(JSON.stringify({
    mcpServers: {
      remote: { url: 'https://remote.example/mcp' },
      localCli: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'] },
    },
  }))
  assert.equal(parsed.entries.length, 1)
  assert.deepEqual(parsed.skippedStdio, ['localCli'])

  // Export redacts header values
  const exported = JSON.parse(exportMcpServersJson([
    { id: 'e1', name: 'API', description: '', kind: 'external', enabled: true, status: 'connected', url: 'https://api.example/mcp', headers: { Authorization: 'Bearer secret' }, tools: [], addedAt: 0 },
  ]))
  assert.equal(exported.mcpServers.API.headers.Authorization, '<REDACTED>')

  // Built-in resource & prompt work offline
  const studio = builtins.find(s => s.id === 'mde-studio-mcp')
  const res = await readMcpResource(studio, 'mde://workspace/active-artifact', {
    activeArtifact: { id: 'a1', title: 'Test', filename: 'test.md', category: 'report', markdown: '# Hello', updatedAt: 0 },
  })
  assert.equal(res.ok, true)
  assert.ok(res.content.includes('# Hello'))

  const prompt = await getMcpPrompt(studio, 'audit_document', { focus: 'charts' })
  assert.equal(prompt.ok, true)
  assert.ok(prompt.combinedText.includes('charts'))
})

test('concurrent SessionRunRegistry isolates sessions and restoreSessions preserves resumable & remote checkpoints', () => {
  const reg = new SessionRunRegistry()
  const c1 = reg.start('chat-a')
  const c2 = reg.start('chat-b')
  assert.equal(reg.size, 2)
  assert.equal(reg.abort('chat-a'), true)
  assert.equal(c1.signal.aborted, true)
  assert.equal(c2.signal.aborted, false)
  assert.deepEqual(reg.runningIds(), ['chat-b'])
  reg.abortAll()
  assert.equal(c2.signal.aborted, true)
  assert.equal(reg.size, 0)

  const localInterrupted = {
    id: 'local-1', title: 'Local', updatedAt: 100, status: 'running',
    pendingRun: { prompt: 'Build report', mode: 'dashboard', assistantMsgId: 'a1', startedAt: 90, provider: 'builtin' },
    messages: [{ id: 'a1', role: 'assistant', content: '', isStreaming: true, steps: [{ title: 'Plan', status: 'running' }] }],
    artifacts: [],
  }
  const remoteRunning = {
    id: 'remote-1', title: 'Remote', updatedAt: 200, status: 'running',
    pendingRun: {
      prompt: 'Long job', mode: 'research', assistantMsgId: 'a2', startedAt: 150, provider: 'openai',
      remoteJobId: 'job-99', workerUrl: 'http://localhost:8787',
    },
    messages: [{ id: 'a2', role: 'assistant', content: 'Working...', isStreaming: true, steps: [{ title: 'Analyze', status: 'running' }] }],
    artifacts: [],
  }
  const [restoredLocal, restoredRemote] = restoreSessions([localInterrupted, remoteRunning])
  assert.equal(restoredLocal.status, 'error')
  assert.equal(restoredLocal.pendingRun?.prompt, 'Build report')
  assert.ok(Number.isFinite(restoredLocal.pendingRun?.interruptedAt))

  assert.equal(restoredRemote.status, 'running')
  assert.equal(restoredRemote.messages[0].isStreaming, true)
  assert.equal(restoredRemote.messages[0].steps[0].status, 'running')
  assert.equal(restoredRemote.pendingRun?.remoteJobId, 'job-99')
})

test('remote background worker client health, submit, poll updates, and cancel', async t => {
  let pollCount = 0
  let cancelledId = null
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const u = String(url)
    if (u.endsWith('/health')) {
      return Response.json({ ok: true, version: '1.0.0', activeJobs: 1 })
    }
    if (u.endsWith('/jobs') && options.method === 'POST') {
      return Response.json({ jobId: 'job-abc', status: 'running' }, { status: 202 })
    }
    if (u.endsWith('/jobs/job-abc') && options.method === 'DELETE') {
      cancelledId = 'job-abc'
      return Response.json({ ok: true })
    }
    if (u.endsWith('/jobs/job-abc')) {
      pollCount++
      if (pollCount === 1) {
        return Response.json({
          jobId: 'job-abc', status: 'running', updatedAt: 1,
          plan: [{ id: 'p1', label: 'Step 1', done: false }],
          summary: 'Halfway...',
        })
      }
      return Response.json({
        jobId: 'job-abc', status: 'completed', updatedAt: 2,
        plan: [{ id: 'p1', label: 'Step 1', done: true }],
        summary: 'All done!',
        artifact: { id: 'art-1', title: 'Report', filename: 'report.md', category: 'report', markdown: '# Done', updatedAt: 2 },
      })
    }
    throw new Error(`Unexpected URL ${u}`)
  })

  const health = await checkWorkerHealth('http://localhost:8787/')
  assert.equal(health.ok, true)
  assert.equal(health.activeJobs, 1)

  const { jobId } = await submitRemoteJob('http://localhost:8787', {
    sessionId: 's1', prompt: 'Hi', mode: 'auto',
    settings: { provider: 'builtin', apiKey: '', baseUrl: '', model: '', systemPrompt: '', theme: 'light', allowDemos: true, showDiagnostics: true },
  })
  assert.equal(jobId, 'job-abc')

  const summaries = []
  let receivedArtifact = null
  const finalSnap = await pollRemoteJob('http://localhost:8787', jobId, {
    onPlanUpdate: () => {},
    onStepUpdate: () => {},
    onArtifactUpdate: (a) => { receivedArtifact = a },
    onSummaryUpdate: (text) => { summaries.push(text) },
  }, undefined, 5)

  assert.equal(finalSnap.status, 'completed')
  assert.deepEqual(summaries, ['Halfway...', 'All done!'])
  assert.equal(receivedArtifact?.filename, 'report.md')

  await cancelRemoteJob('http://localhost:8787', jobId)
  assert.equal(cancelledId, 'job-abc')
})

test('parseLlmResponse recovers unclosed artifact tags and infers dashboard category', async () => {
  const { register } = await import('node:module')
  globalThis.HTMLElement ??= class {}
  globalThis.customElements ??= { get: () => undefined, define: () => {} }
  register(
    `data:text/javascript,${encodeURIComponent(
      `export async function load(url, context, nextLoad) {
        if (url.endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default "";' }
        return nextLoad(url, context)
      }`,
    )}`,
  )
  const { ensureUniqueFilename, normalizeMdeMarkdown, parseLlmResponse, shouldCreateNewArtifact, validateMdeChartBlocks, validateMdeEmailDocument } = await import('../src/lib/agentEngine.ts')
  const raw = `<summary>Done</summary>\n<artifact title="Q4 Sales" filename="q4.md">\n::::: dashboard {title="Q4" columns=4}\n:::: kpi {label="Sales" value="$100"}\n::::\n:::::`
  const parsed = parseLlmResponse(raw, 'Q4 Sales', 'auto')
  assert.equal(parsed.summary, 'Done')
  assert.equal(parsed.category, 'dashboard')
  assert.equal(parsed.filename, 'q4.md')
  assert.ok(parsed.artifactMarkdown?.includes('::::: dashboard'))

  // Creating a presentation after a dashboard must create a new file instead of overwriting
  const dash = { category: 'dashboard', filename: 'world-population.md' }
  assert.equal(shouldCreateNewArtifact(dash, 'presentation'), true)
  assert.equal(shouldCreateNewArtifact(dash, 'auto', 'presentation', 'slides.md'), true)
  assert.equal(shouldCreateNewArtifact(dash, 'dashboard', 'dashboard', 'world-population.md'), false)

  // Unique filename deduplication avoids collisions across artifacts
  const existingFiles = [
    { id: '1', filename: 'report.md' },
    { id: '2', filename: 'report-2.md' },
  ]
  assert.equal(ensureUniqueFilename('report.md', existingFiles), 'report-3.md')
  assert.equal(ensureUniqueFilename('report.md', existingFiles, '1'), 'report.md')

  // Deterministic 0ms normalizer unwraps outer ```markdown fences and fixes common LLM slip-ups
  const wrappedDoc = '```markdown\n# Title\n::::: dashboard {title="D"}\n:::::\n```'
  assert.equal(normalizeMdeMarkdown(wrappedDoc), '# Title\n::::: dashboard {title="D"}\n:::::')

  const messy = ':::: notes\nHi\n::::\n:badge[OK]{variant=success}\n::: mermaid\ngraph TD\n  A-->B\n:::\n```chart\n{"type":"bar","data":{"labels":["Q1"],"datasets":[{"label":"Sales","data":[10]}]}}\n```\n:::::\n```text\n\n```'
  const cleaned = normalizeMdeMarkdown(messy)
  assert.ok(cleaned.includes(':::: speaker-notes'))
  assert.ok(cleaned.includes(':badge[OK]{variant=accent}'))
  assert.ok(cleaned.includes('```mermaid\ngraph TD\n  A-->B\n```'))
  assert.equal(cleaned.includes('\n:::::'), false)
  assert.equal(cleaned.includes('```text'), false)
  assert.equal(validateMdeChartBlocks(cleaned).length, 0)

  // Catch raw MJML in email mode and pass proper MDE email Markdown
  assert.ok(validateMdeEmailDocument('```mjml\n<mjml></mjml>\n```', 'email').length >= 1)
  assert.equal(
    validateMdeEmailDocument('---\ntitle: Launch\npreview: Hi\n---\n::: hero {eyebrow="NEW"}\n# Hi\n:::', 'email').length,
    0,
  )

  // Recover MDE Markdown placed after </summary> without <artifact> tags
  const untagged = `<summary>Created dashboard</summary>\n\n::::: dashboard {title="Q4" columns=4}\n:::: kpi {label="Rev" value="$50"}\n::::\n:::::`
  const parsedUntagged = parseLlmResponse(untagged, 'Q4', 'dashboard')
  assert.equal(parsedUntagged.summary, 'Created dashboard')
  assert.equal(parsedUntagged.category, 'dashboard')
  assert.ok(parsedUntagged.artifactMarkdown?.includes('::::: dashboard'))

  // Catch Chart.js format mistake and pass valid MDE chart JSON
  const badChart = '```chart\n{"type":"line","data":{"labels":["Jan"],"datasets":[{"data":[10]}]}}\n```'
  assert.equal(validateMdeChartBlocks(badChart).length, 1)
  const goodChart = '```chart\n{"type":"line","labels":["Jan","Feb"],"series":[{"name":"Sales","values":[10,20]}]}\n```'
  assert.equal(validateMdeChartBlocks(goodChart).length, 0)
})

test('readEnvSettings hydrates dev .env settings and blocks API keys in production', async () => {
  const { mergeSettingsWithEnv, readEnvSettings } = await import('../src/lib/envSettings.ts')
  const defaults = {
    provider: 'builtin', apiKey: '', baseUrl: 'http://localhost:11434/v1',
    model: '', systemPrompt: '', theme: 'light', allowDemos: true, showDiagnostics: true,
  }

  const devPatch = readEnvSettings({
    DEV: true,
    VITE_LLM_PROVIDER: 'openai',
    VITE_LLM_API_KEY: 'sk-dev-test',
    VITE_LLM_MODEL: 'gpt-4.1-mini',
    VITE_WORKFLOW_ENABLED: 'true',
    VITE_PLANNER_MODEL: 'gpt-4o-mini',
    VITE_BACKGROUND_WORKER_URL: 'http://localhost:8787',
  })
  const merged = mergeSettingsWithEnv(defaults, devPatch, { theme: 'ocean' })
  assert.equal(merged.provider, 'openai')
  assert.equal(merged.apiKey, 'sk-dev-test')
  assert.equal(merged.model, 'gpt-4.1-mini')
  assert.equal(merged.workflowByProvider?.openai?.plannerModel, 'gpt-4o-mini')
  assert.equal(merged.backgroundWorkerUrl, 'http://localhost:8787')
  assert.equal(merged.theme, 'ocean')

  const prodPatch = readEnvSettings({
    DEV: false,
    VITE_LLM_PROVIDER: 'openai',
    VITE_LLM_API_KEY: 'sk-must-not-leak',
  })
  assert.equal(prodPatch.apiKey, undefined)
})

test('default external Browser Automation MCP server is pre-installed', () => {
  const servers = loadMcpServers('http://127.0.0.1:8788/mcp')
  const browserMcp = servers.find(s => s.id === DEFAULT_BROWSER_MCP_ID)
  assert.ok(browserMcp)
  assert.equal(browserMcp.kind, 'external')
  assert.equal(browserMcp.enabled, true)
  assert.equal(browserMcp.url, 'http://127.0.0.1:8788/mcp')
})

test('mde_patch_artifact applies surgical single and batch edits to active artifact', async () => {
  const studio = getBuiltinMcpServers().find(s => s.id === 'mde-studio-mcp')
  let latestMd = '# Report\n- Alpha: 10\n- Beta: 20\n'
  const artifact = { id: 'a1', title: 'Report', filename: 'report.md', category: 'report', markdown: latestMd, updatedAt: 0 }

  const single = await executeMcpTool(
    studio,
    'mde_patch_artifact',
    { find: '- Alpha: 10', replace: '- Alpha: 99' },
    { activeArtifact: artifact, onUpdateActiveArtifact: (md) => { latestMd = md } },
  )
  assert.equal(single.ok, true)
  assert.ok(latestMd.includes('- Alpha: 99'))

  const batch = await executeMcpTool(
    studio,
    'mde_patch_artifact',
    { editsJson: JSON.stringify([{ find: '- Alpha: 99', replace: '- Alpha: 100' }, { find: '- Beta: 20', replace: '- Beta: 21' }]) },
    { activeArtifact: { ...artifact, markdown: latestMd }, onUpdateActiveArtifact: (md) => { latestMd = md } },
  )
  assert.equal(batch.ok, true)
  assert.ok(latestMd.includes('- Alpha: 100'))

  const miss = await executeMcpTool(
    studio,
    'mde_patch_artifact',
    { find: 'does-not-exist', replace: 'x' },
    { activeArtifact: artifact },
  )
  assert.equal(miss.ok, false)
})

test('MDE patch rejects missing or ambiguous edits without saving an earlier edit', async () => {
  const studio = getBuiltinMcpServers().find(s => s.id === 'mde-studio-mcp')
  const artifact = { filename: 'report.md', markdown: 'Heading\nRevenue\nRevenue' }
  for (const find of ['Revenue', 'Absent']) {
    const result = await executeMcpTool(studio, 'mde_patch_artifact', {
      edits: [{ find: 'Heading', replace: 'New heading' }, { find, replace: 'Sales' }],
    }, { activeArtifact: artifact, onUpdateActiveArtifact: () => assert.fail('An invalid batch must not update the document') })
    assert.equal(result.ok, false)
    assert.match(result.content, /No edits applied/)
  }
})

test('encodeSharedPreview and decodeSharedPreview round-trip Thai MDE version snapshots', async () => {
  const { decodeSharedPreview, encodeSharedPreview } = await import('../src/lib/sharePreview.ts')
  const largeDoc = '# ประชากรโลก 2026\n\n::::: dashboard {title="ภาพรวม" columns=4}\n:::: kpi {label="ประชากร" value="8.05B"}\n::::\n:::::\n' + 'รายละเอียดสถิติประชากรโลกและแนวโน้มการเติบโตของภูมิภาคต่าง ๆ\n'.repeat(120)
  const encoded = await encodeSharedPreview({
    title: 'ประชากรโลก 2026',
    filename: 'world-population-2026.md',
    category: 'dashboard',
    theme: 'ocean',
    versionLabel: 'v3',
    markdown: largeDoc,
  })
  assert.equal(encoded.ok, true)
  assert.ok(encoded.hash.startsWith('#share='))

  const decoded = await decodeSharedPreview(encoded.hash)
  assert.ok(decoded)
  assert.equal(decoded.title, 'ประชากรโลก 2026')
  assert.equal(decoded.filename, 'world-population-2026.md')
  assert.equal(decoded.category, 'dashboard')
  assert.equal(decoded.theme, 'ocean')
  assert.equal(decoded.versionLabel, 'v3')
  assert.ok(decoded.markdown.includes('::::: dashboard'))
})
