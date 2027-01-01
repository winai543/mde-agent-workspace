import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'

test('worker authenticates each job and hides it from a different account', { timeout: 30000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'mde-worker-auth-'))
  const alice = 'a'.repeat(40)
  const bob = 'b'.repeat(40)
  const child = spawn(process.execPath, ['--experimental-strip-types', 'server/background-worker.mjs'], {
    env: {
      ...process.env, MDE_WORKER_PORT: '0', MDE_WORKER_HOST: '127.0.0.1',
      MDE_WORKER_TOKENS: JSON.stringify({ alice, bob }), MDE_WORKER_JOBS_DIR: directory,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  const output = createInterface({ input: child.stdout })
  try {
    const [line] = await once(output, 'line', { signal: AbortSignal.timeout(12000) })
    const base = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
    assert.ok(base)
    const request = (route, token, options = {}) => fetch(base + route, {
      ...options,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers },
      signal: AbortSignal.timeout(5000),
    })
    assert.equal((await request('/health')).status, 401)
    assert.equal((await request('/health', alice, { headers: { Origin: 'https://untrusted.example' } })).status, 403)
    const accepted = await request('/jobs', alice, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Analyze these attachments',
        attachments: [
          { name: 'report.md', content: '# Sample', size: 8 },
          { name: 'broken.csv', content: 'Column\n"Unclosed', size: 16 },
        ],
      }),
    })
    assert.equal(accepted.status, 202)
    const { jobId } = await accepted.json()
    const job = '/jobs/' + jobId
    assert.equal((await request(job, bob)).status, 404)
    assert.equal((await request(job, bob, { method: 'DELETE' })).status, 404)
    let snapshot
    for (let attempt = 0; attempt < 20; attempt++) {
      snapshot = await (await request(job, alice)).json()
      if (snapshot.status !== 'running') break
      await delay(100)
    }
    assert.equal(snapshot.status, 'completed-with-warnings')
    assert.equal(snapshot.artifacts.length, 1)
    assert.equal(snapshot.owner, undefined)
  } finally {
    output.close()
    child.kill('SIGTERM')
    await exited
    await rm(directory, { recursive: true, force: true })
  }
})
