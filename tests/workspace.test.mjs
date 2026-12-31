import test from 'node:test'
import assert from 'node:assert/strict'
import { restoreSessions } from '../src/lib/sessions.ts'
import { matchBuiltinScenario, STARTER_TASKS } from '../src/lib/scenarios.ts'
import {
  discoverExternalMcpServer, executeMcpTool, getBuiltinMcpServers,
  getActiveMcpTools, saveMcpServers, parseMcpServersJson,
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
