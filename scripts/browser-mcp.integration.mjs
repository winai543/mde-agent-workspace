import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'

const fixture = `<!doctype html><meta charset="utf-8"><title>MCP fixture</title>
<main>
  <button disabled id="slow">Start</button>
  <p id="status">Waiting</p>
  <form><label>Name <input id="name" required></label><button>Submit</button></form>
  <a href="/second">Next page</a>
  <button>Duplicate</button><button>Duplicate</button>
</main>
<script>
  const slow = document.getElementById('slow')
  const status = document.getElementById('status')
  slow.addEventListener('click', () => status.textContent = 'Started')
  setTimeout(() => { slow.disabled = false }, 1000)
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    status.textContent = 'Submitted ' + document.querySelector('#name').value
  })
</script>`

async function startMcp(profile, tokens = {}) {
  const child = spawn(process.execPath, ['server/browser-mcp-server.mjs'], {
    env: { ...process.env, MDE_BROWSER_MCP_HOST: '127.0.0.1', MDE_BROWSER_MCP_PORT: '0', MDE_BROWSER_PROFILE_DIR: profile, MDE_BROWSER_MCP_TOKENS: Object.keys(tokens).length ? JSON.stringify(tokens) : '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  const output = createInterface({ input: child.stdout })
  try {
    const startup = once(output, 'line', { signal: AbortSignal.timeout(12000) })
    const [line] = await Promise.race([
      startup,
      exited.then(([code]) => { throw new Error(`Browser MCP exited during startup (${code}).`) }),
    ])
    const endpoint = line.match(/http:\/\/127\.0\.0\.1:\d+\/mcp/)?.[0]
    assert.ok(endpoint, line)
    return {
      endpoint,
      async stop() {
        child.kill('SIGTERM')
        const [code] = await exited
        assert.equal(code, 0)
      },
    }
  } catch (error) {
    child.kill()
    await exited
    throw error
  } finally {
    output.close()
  }
}

async function connect(endpoint, token) {
  let rpcId = 0
  let session
  async function rpc(method, params) {
    const response = await fetch(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
      headers: { 'content-type': 'application/json', ...(session ? { 'mcp-session-id': session } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    })
    assert.equal(response.status, 200)
    session ??= response.headers.get('mcp-session-id')
    const payload = await response.json()
    assert.equal(payload.error, undefined)
    return payload.result
  }

  await rpc('initialize', { protocolVersion: '2025-03-26' })
  const { tools } = await rpc('tools/list')
  assert.ok(tools.some(tool => tool.name === 'browser_read_url'))
  const call = async (name, args, expectError = false) => {
    const result = await rpc('tools/call', { name: 'browser_' + name, arguments: args })
    assert.equal(Boolean(result.isError), expectError, result.content?.[0]?.text)
    return result.structuredContent ?? result.content
  }
  return Object.assign(call, { sessionId: session })
}

test('Playwright Browser MCP controls a real browser and reuses its automation profile', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'mde-playwright-mcp-'))
  const site = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(req.url === '/second' ? '<title>Second tab</title><main>Another page</main>' : fixture)
  })
  let mcp
  try {
    site.listen(0, '127.0.0.1')
    await once(site, 'listening')
    const url = `http://127.0.0.1:${site.address().port}/`
    mcp = await startMcp(profile)

    const health = await fetch(new URL('/health', mcp.endpoint)).then(response => response.json())
    assert.equal(health.engine, 'playwright')
    assert.equal(health.chromeFound, true)
    const call = await connect(mcp.endpoint)

    const denied = await fetch(mcp.endpoint, { method: 'OPTIONS', headers: { Origin: 'https://untrusted.example' } })
    assert.equal(denied.status, 403)
    const localOrigin = new URL(url).origin
    const preflight = await fetch(mcp.endpoint, { method: 'OPTIONS', headers: { Origin: localOrigin } })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), localOrigin)
    assert.equal((await call('navigate', { url, waitMs: 0 })).title, 'MCP fixture')
    const page = await call('read_url', { url: url + 'second' })
    assert.equal(page.title, 'Second tab')
    assert.equal(page.text, 'Another page')
    const tabsAfterRead = await call('tabs', { action: 'list' })
    assert.deepEqual(tabsAfterRead.tabs.map(tab => [tab.title, tab.active]), [['MCP fixture', true]])
    const concurrent = await connect(mcp.endpoint)
    await concurrent('navigate', { url: url + 'second', waitMs: 0 })
    assert.equal((await concurrent('tabs', { action: 'list' })).tabs[0].title, 'Second tab')
    const result = await call('click', { text: 'Start' })
    assert.equal(result.clicked.text, 'Start')
    assert.equal((await call('extract_content', { selector: '#status' })).text, 'Started')
    const ambiguous = await call('click', { text: 'Duplicate' }, true)
    assert.match(ambiguous[0].text, /strict mode violation/)
    await call('type', { selector: '#name', text: 'ทดสอบ Playwright', submit: true })
    assert.equal((await call('extract_content', { selector: '#status' })).text, 'Submitted ทดสอบ Playwright')
    const links = await call('extract_content', { selector: 'main', includeLinks: true })
    assert.equal(links.links[0].href, url + 'second')

    const shot = await call('screenshot', { fullPage: true })
    assert.deepEqual(Buffer.from(shot[1].data, 'base64').subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'))
    assert.equal((await call('tabs', { action: 'new', url: url + 'second' })).activeTab.title, 'Second tab')
    assert.equal((await call('tabs', { action: 'list' })).tabs.filter(tab => tab.active)[0].index, 1)
    await call('tabs', { action: 'switch', index: 0 })
    await call('tabs', { action: 'close', index: 1 })
    assert.equal((await call('tabs', { action: 'list' })).tabs.length, 1)

    await call('evaluate', { expression: 'localStorage.setItem("mde-profile", "persisted")' })
    await mcp.stop()
    mcp = null
    mcp = await startMcp(profile)
    const reconnect = await connect(mcp.endpoint)
    await reconnect('navigate', { url, waitMs: 0 })
    const persisted = await reconnect('evaluate', { expression: 'localStorage.getItem("mde-profile")' })
    assert.equal(persisted[0].text, 'persisted')
  } finally {
    try {
      await mcp?.stop()
    } finally {
      site.close()
      await rm(profile, { recursive: true, force: true })
    }
  }
})

test('Browser MCP isolates browser storage by account and rejects a foreign session', { timeout: 90000 }, async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'mde-playwright-auth-'))
  const site = createServer((_, res) => res.end('<title>Profile check</title>'))
  const tokens = { alice: 'a'.repeat(40), bob: 'b'.repeat(40) }
  let mcp
  try {
    site.listen(0, '127.0.0.1')
    await once(site, 'listening')
    const url = `http://127.0.0.1:${site.address().port}/`
    mcp = await startMcp(profile, tokens)
    assert.equal((await fetch(new URL('/health', mcp.endpoint))).status, 401)
    const alice = await connect(mcp.endpoint, tokens.alice)
    const bob = await connect(mcp.endpoint, tokens.bob)
    await alice('navigate', { url, waitMs: 0 })
    await alice('evaluate', { expression: 'localStorage.setItem("profile-check", "alice")' })
    await bob('navigate', { url, waitMs: 0 })
    const result = await bob('evaluate', { expression: 'localStorage.getItem("profile-check")' })
    assert.equal(result[0].text, 'null')
    const foreign = await fetch(mcp.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Mcp-Session-Id': alice.sessionId, Authorization: 'Bearer ' + tokens.bob },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(foreign.status, 404)
  } finally {
    try { await mcp?.stop() } finally {
      site.close()
      await rm(profile, { recursive: true, force: true })
    }
  }
})
