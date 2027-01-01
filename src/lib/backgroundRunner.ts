import type {
  AgentMode,
  AgentPlanItem,
  AgentSettings,
  AgentStep,
  Artifact,
  AttachedFile,
  ChatMessage,
  McpServerConfig,
} from '../types'

// ============================================================================
// Concurrent Per-Session Run Registry
// ============================================================================

export class SessionRunRegistry {
  private controllers = new Map<string, AbortController>()

  start(sessionId: string): AbortController {
    this.controllers.get(sessionId)?.abort()
    const controller = new AbortController()
    this.controllers.set(sessionId, controller)
    return controller
  }

  finish(sessionId: string, controller: AbortController): void {
    if (this.controllers.get(sessionId) === controller) {
      this.controllers.delete(sessionId)
    }
  }

  abort(sessionId: string): boolean {
    const controller = this.controllers.get(sessionId)
    if (!controller) return false
    this.controllers.delete(sessionId)
    controller.abort()
    return true
  }

  abortAll(): void {
    for (const controller of this.controllers.values()) {
      controller.abort()
    }
    this.controllers.clear()
  }

  isRunning(sessionId: string): boolean {
    return this.controllers.has(sessionId)
  }

  runningIds(): string[] {
    return [...this.controllers.keys()]
  }

  get size(): number {
    return this.controllers.size
  }
}

// ============================================================================
// Remote Background Worker Client (True Closed-Browser Execution)
// ============================================================================

export interface RemoteJobRequest {
  sessionId: string
  prompt: string
  mode: AgentMode
  settings: AgentSettings
  currentArtifact?: Artifact | null
  sessionArtifacts?: Pick<Artifact, 'id' | 'filename' | 'title' | 'category'>[]
  history?: ChatMessage[]
  attachments?: AttachedFile[]
  mcpServers?: McpServerConfig[]
}

export interface RemoteJobSnapshot {
  jobId: string
  sessionId?: string
  status: 'running' | 'completed' | 'completed-with-warnings' | 'error' | 'cancelled'
  plan?: AgentPlanItem[]
  steps?: AgentStep[]
  artifact?: Artifact | null
  artifacts?: Artifact[]
  summary?: string
  error?: string
  updatedAt?: number
}

export interface RemoteJobCallbacks {
  onPlanUpdate: (plan: AgentPlanItem[]) => void
  onStepUpdate: (steps: AgentStep[]) => void
  onArtifactUpdate: (artifact: Artifact) => void
  onSummaryUpdate: (content: string, isStreaming: boolean) => void
}

export function normalizeWorkerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export class WorkerAuthorizationError extends Error {}

function workerHeaders(base: string, token?: string): Record<string, string> {
  const url = new URL(base)
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) {
    throw new WorkerAuthorizationError('Use HTTPS for a worker outside localhost.')
  }
  return token?.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}
}

export async function checkWorkerHealth(
  workerUrl: string,
  signal?: AbortSignal,
  token?: string,
): Promise<{ ok: boolean; activeJobs?: number; version?: string; error?: string }> {
  const base = normalizeWorkerUrl(workerUrl)
  if (!/^https?:\/\//i.test(base)) {
    return { ok: false, error: 'Worker URL must start with http:// or https://' }
  }
  try {
    const res = await fetch(`${base}/health`, {
      headers: workerHeaders(base, token),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000),
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const data = (await res.json()) as { ok?: boolean; activeJobs?: number; version?: string }
    return {
      ok: data.ok !== false,
      activeJobs: typeof data.activeJobs === 'number' ? data.activeJobs : 0,
      version: data.version,
    }
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof TypeError
          ? `Cannot reach ${base}. Start it with "npm run worker" or check CORS/URL.`
          : err instanceof Error
            ? err.message
            : 'Worker health check failed',
    }
  }
}

export async function submitRemoteJob(
  workerUrl: string,
  payload: RemoteJobRequest,
  signal?: AbortSignal,
  token?: string,
): Promise<{ jobId: string }> {
  const base = normalizeWorkerUrl(workerUrl)
  const res = await fetch(`${base}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...workerHeaders(base, token) },
    redirect: 'error',
    body: JSON.stringify(payload),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Background Worker HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
  }
  const data = (await res.json()) as { jobId?: string }
  if (!data.jobId) throw new Error('Background Worker did not return a jobId')
  return { jobId: data.jobId }
}

export async function cancelRemoteJob(workerUrl: string, jobId: string, token?: string): Promise<void> {
  const base = normalizeWorkerUrl(workerUrl)
  if (!base || !jobId) return
  try {
    await fetch(`${base}/jobs/${encodeURIComponent(jobId)}`, {
      method: 'DELETE',
      headers: workerHeaders(base, token),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    // Best-effort cancellation
  }
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

export async function pollRemoteJob(
  workerUrl: string,
  jobId: string,
  callbacks: RemoteJobCallbacks,
  signal?: AbortSignal,
  pollIntervalMs = 700,
  token?: string,
): Promise<RemoteJobSnapshot> {
  const base = normalizeWorkerUrl(workerUrl)
  let lastUpdatedAt = -1
  let consecutiveErrors = 0

  while (true) {
    signal?.throwIfAborted()
    try {
      const res = await fetch(`${base}/jobs/${encodeURIComponent(jobId)}`, {
        headers: workerHeaders(base, token),
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
      })
      if (res.status === 401) throw new WorkerAuthorizationError('Enter the worker access token in Settings to reconnect.')
      if (res.status === 404) {
        throw new Error('Background job not found on worker (it may have expired or been cleared).')
      }
      if (!res.ok) {
        throw new Error(`Background Worker HTTP ${res.status}`)
      }

      consecutiveErrors = 0
      const snap = (await res.json()) as RemoteJobSnapshot
      const changed = snap.updatedAt !== lastUpdatedAt || snap.status !== 'running'
      if (changed) {
        lastUpdatedAt = snap.updatedAt ?? Date.now()
        if (Array.isArray(snap.plan)) callbacks.onPlanUpdate(snap.plan)
        if (Array.isArray(snap.steps)) callbacks.onStepUpdate(snap.steps)
        if (Array.isArray(snap.artifacts)) snap.artifacts.forEach(artifact => callbacks.onArtifactUpdate(artifact))
        else if (snap.artifact) callbacks.onArtifactUpdate(snap.artifact)
        if (typeof snap.summary === 'string') {
          callbacks.onSummaryUpdate(snap.summary, snap.status === 'running')
        }
      }

      if (snap.status !== 'running') {
        return snap
      }
    } catch (err) {
      if (err instanceof WorkerAuthorizationError || (err instanceof DOMException && err.name === 'AbortError')) throw err
      consecutiveErrors++
      if (consecutiveErrors >= 5) {
        throw err
      }
    }

    await waitMs(pollIntervalMs, signal)
  }
}

// ============================================================================
// Desktop Notifications & Cross-Tab Sync
// ============================================================================

export function getNotificationPermission(): 'granted' | 'denied' | 'default' | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission
}

export async function requestNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

export function notifyBackgroundTask(title: string, body: string, onClick?: () => void): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return
  if (Notification.permission !== 'granted') return
  try {
    const n = new Notification(title, {
      body: body.slice(0, 140),
      tag: 'mde-agent-bg-task',
    })
    if (onClick) {
      n.onclick = () => {
        window.focus()
        onClick()
        n.close()
      }
    }
  } catch {
    // Ignore notification errors in restricted contexts
  }
}

export interface WorkspaceSyncHandle {
  notifyUpdated: () => void
  close: () => void
}

export function createWorkspaceSyncChannel(onExternalUpdate: () => void): WorkspaceSyncHandle {
  if (typeof BroadcastChannel === 'undefined') {
    return { notifyUpdated: () => {}, close: () => {} }
  }
  const tabId = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const channel = new BroadcastChannel('mde-agent-workspace-sync')
  channel.onmessage = (event: MessageEvent<{ type?: string; sender?: string }>) => {
    if (event.data?.type === 'sessions-updated' && event.data.sender !== tabId) {
      onExternalUpdate()
    }
  }
  return {
    notifyUpdated: () => {
      try {
        channel.postMessage({ type: 'sessions-updated', sender: tabId })
      } catch {
        // ignore closed channel
      }
    },
    close: () => {
      try {
        channel.close()
      } catch {
        // ignore
      }
    },
  }
}
