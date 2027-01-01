/**
 * MDE Agent Workspace — Optional Remote Background Worker (Node 22+)
 *
 * Enables true closed-browser background execution:
 *   npm run worker
 *
 * Configure `http://localhost:8787` in Settings -> Background execution & notifications.
 * Jobs continue executing even after closing the browser tab or quitting the browser,
 * and sync automatically when the workspace is reopened.
 */

import http from 'node:http'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { register } from 'node:module'
import path from 'node:path'

// Minimal shims for @winai/mde browser custom elements & CSS imports under Node.js
if (typeof globalThis.HTMLElement === 'undefined') {
  globalThis.HTMLElement = class HTMLElement {}
}
if (typeof globalThis.customElements === 'undefined') {
  globalThis.customElements = { get: () => undefined, define: () => {} }
}
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function load(url, context, nextLoad) {
      if (url.endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default "";' }
      return nextLoad(url, context)
    }`,
  )}`,
)

const { runAgentTask } = await import('../src/lib/agentEngine.ts')

const PORT = Number(process.env.MDE_WORKER_PORT || 8787)
const HOST = process.env.MDE_WORKER_HOST || '127.0.0.1'
const JOBS_DIR = path.resolve(process.cwd(), '.worker-jobs')

const jobs = new Map()
const controllers = new Map()

await mkdir(JOBS_DIR, { recursive: true })

// Recover any orphaned 'running' jobs left behind if the worker restarted mid-task
try {
  const files = await readdir(JOBS_DIR)
  for (const file of files) {
    if (!file.endsWith('.json')) continue
    const full = path.join(JOBS_DIR, file)
    try {
      const parsed = JSON.parse(await readFile(full, 'utf8'))
      if (parsed && parsed.status === 'running') {
        parsed.status = 'error'
        parsed.error = 'Background worker restarted before this job completed.'
        parsed.updatedAt = Date.now()
        await writeFile(full, JSON.stringify(parsed), 'utf8')
      }
    } catch {
      // ignore corrupted file
    }
  }
} catch {
  // ignore readdir errors
}

function jobFile(jobId) {
  const safe = jobId.replace(/[^a-zA-Z0-9_-]/g, '')
  return path.join(JOBS_DIR, `${safe}.json`)
}

const writes = new Map()

async function persistJob(job) {
  jobs.set(job.jobId, job)
  const next = (writes.get(job.jobId) ?? Promise.resolve())
    .then(() => writeFile(jobFile(job.jobId), JSON.stringify(job), 'utf8'))
    .catch(err => console.error(`[worker] failed to persist ${job.jobId}:`, err))
  writes.set(job.jobId, next)
  await next
  if (writes.get(job.jobId) === next) writes.delete(job.jobId)
}

async function loadJob(jobId) {
  if (jobs.has(jobId)) return jobs.get(jobId)
  try {
    const raw = await readFile(jobFile(jobId), 'utf8')
    const parsed = JSON.parse(raw)
    jobs.set(jobId, parsed)
    return parsed
  } catch {
    return null
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  })
  res.end(JSON.stringify(data))
}

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 15 * 1024 * 1024) throw new Error('Payload too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    })
    res.end()
    return
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      version: '1.0.0',
      activeJobs: controllers.size,
    })
    return
  }

  if (req.method === 'POST' && url.pathname === '/jobs') {
    try {
      const body = await readJsonBody(req)
      const jobId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      const job = {
        jobId,
        sessionId: body.sessionId,
        status: 'running',
        plan: [],
        steps: [],
        artifact: null,
        artifacts: [],
        summary: '',
        updatedAt: Date.now(),
      }
      await persistJob(job)

      const controller = new AbortController()
      controllers.set(jobId, controller)

      // Execute asynchronously in the background independent of the HTTP request
      void (async () => {
        try {
          const incomingSettings = body.settings || {
            provider: 'builtin',
            apiKey: '',
            baseUrl: '',
            model: '',
            systemPrompt: '',
            theme: 'light',
            allowDemos: true,
            showDiagnostics: true,
          }
          const resolvedSettings = {
            ...incomingSettings,
            apiKey:
              incomingSettings.apiKey ||
              process.env.VITE_LLM_API_KEY ||
              process.env.OPENAI_API_KEY ||
              process.env.GEMINI_API_KEY ||
              '',
          }
          await runAgentTask(
            String(body.prompt || ''),
            body.mode || 'auto',
            resolvedSettings,
            {
              onPlanUpdate: (plan) => {
                job.plan = plan
                job.updatedAt = Date.now()
                void persistJob(job)
              },
              onStepUpdate: (steps) => {
                job.steps = steps
                job.updatedAt = Date.now()
                void persistJob(job)
              },
              onArtifactUpdate: (artifact) => {
                job.artifacts = job.artifacts.filter(item => item.id !== artifact.id)
                job.artifacts.push(artifact)
                job.artifact = artifact
                job.updatedAt = Date.now()
                void persistJob(job)
              },
              onSummaryUpdate: (content) => {
                job.summary = content
                job.updatedAt = Date.now()
                void persistJob(job)
              },
            },
            controller.signal,
            {
              currentArtifact: body.currentArtifact ?? null,
              sessionArtifacts: Array.isArray(body.sessionArtifacts) ? body.sessionArtifacts : [],
              history: Array.isArray(body.history) ? body.history : [],
              attachments: Array.isArray(body.attachments) ? body.attachments : [],
              mcpServers: Array.isArray(body.mcpServers) ? body.mcpServers : [],
            },
          )
          if (!controller.signal.aborted) {
            job.status = 'completed'
            job.updatedAt = Date.now()
            await persistJob(job)
          }
        } catch (err) {
          const isAbort = err instanceof DOMException && err.name === 'AbortError'
          job.status = isAbort ? 'cancelled' : 'error'
          job.error = isAbort ? 'Cancelled by user' : err instanceof Error ? err.message : 'Worker execution failed'
          job.updatedAt = Date.now()
          await persistJob(job)
        } finally {
          controllers.delete(jobId)
        }
      })()

      sendJson(res, 202, { jobId, status: 'running' })
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid job payload' })
    }
    return
  }

  const jobMatch = /^\/jobs\/([^/]+)$/.exec(url.pathname)
  if (jobMatch) {
    const jobId = decodeURIComponent(jobMatch[1])
    if (req.method === 'GET') {
      const job = await loadJob(jobId)
      if (!job) {
        sendJson(res, 404, { error: 'Job not found' })
        return
      }
      sendJson(res, 200, job)
      return
    }
    if (req.method === 'DELETE') {
      const controller = controllers.get(jobId)
      if (controller) {
        controller.abort()
        controllers.delete(jobId)
      }
      const job = await loadJob(jobId)
      if (job && job.status === 'running') {
        job.status = 'cancelled'
        job.updatedAt = Date.now()
        await persistJob(job)
      }
      sendJson(res, 200, { ok: true, jobId })
      return
    }
  }

  sendJson(res, 404, { error: 'Not found' })
})

server.listen(PORT, HOST, () => {
  console.log(`MDE Agent Background Worker listening on http://${HOST}:${PORT}`)
})
