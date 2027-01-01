import type { TaskSession } from '../types'
import { imageByteSize, isRasterImage, MAX_ATTACHMENT_BYTES } from './images.ts'

export function openSessionStore() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mde-agent-workspace', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('workspace')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function readStoredSessions(db: IDBDatabase) {
  return new Promise<unknown>((resolve, reject) => {
    const request = db.transaction('workspace').objectStore('workspace').get('sessions')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function writeStoredSessions(db: IDBDatabase, sessions: TaskSession[]) {
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('workspace', 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    transaction.objectStore('workspace').put(sessions, 'sessions')
  })
}

export function restoreSessions(input: unknown): TaskSession[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  return input.filter((s): s is TaskSession => {
    if (!s || typeof s.id !== 'string' || !s.id || seen.has(s.id) ||
        typeof s.title !== 'string' || !Number.isFinite(s.updatedAt) ||
        !Array.isArray(s.messages) || !Array.isArray(s.artifacts)) return false
    if (!s.messages.every((m: TaskSession['messages'][number]) =>
      typeof m?.id === 'string' && typeof m.content === 'string' &&
      (m.role === 'assistant' || m.role === 'user') &&
      (!m.steps || (Array.isArray(m.steps) && m.steps.every(step => typeof step?.title === 'string'))) &&
      (!m.plan || (Array.isArray(m.plan) && m.plan.every(item => typeof item?.label === 'string'))) &&
      (!m.attachments || (Array.isArray(m.attachments) && m.attachments.every(file => typeof file?.name === 'string'))) &&
      (!m.artifactIds || Array.isArray(m.artifactIds)))) return false
    if (!s.artifacts.every((a: TaskSession['artifacts'][number]) =>
      typeof a?.id === 'string' && typeof a.markdown === 'string' &&
      typeof a.filename === 'string' && typeof a.title === 'string')) return false
    seen.add(s.id)
    return true
  }).map(session => {
    const validPending =
      session.pendingRun &&
      typeof session.pendingRun.prompt === 'string' &&
      typeof session.pendingRun.assistantMsgId === 'string' &&
      Number.isFinite(session.pendingRun.startedAt)
        ? session.pendingRun
        : undefined
    const hasRemoteJob = Boolean(validPending?.remoteJobId && validPending?.workerUrl)
    const wasInterruptedLocally = session.status === 'running' && !hasRemoteJob

    return {
      ...session,
      status: wasInterruptedLocally ? 'error' : session.status,
      pendingRun: validPending
        ? wasInterruptedLocally
          ? { ...validPending, interruptedAt: validPending.interruptedAt ?? Date.now() }
          : validPending
        : undefined,
      artifacts: session.artifacts.flatMap(artifact => {
        if (artifact.category === 'image') return isRasterImage(artifact.image) ? [artifact] : []
        return artifact.image ? [{ ...artifact, image: undefined }] : [artifact]
      }),
      messages: session.messages.map(message => ({
        ...message,
        isStreaming: hasRemoteJob && session.status === 'running' ? Boolean(message.isStreaming) : false,
        suggestions: Array.isArray(message.suggestions?.items) && message.suggestions.items.length <= 3 &&
            message.suggestions.items.every(item => typeof item === 'string' && item.trim() && item.length <= 100) &&
            (message.suggestions.artifactId === undefined || typeof message.suggestions.artifactId === 'string') ?
          message.suggestions : undefined,
        plan: message.plan?.map(item => ({
          ...item,
          outline: Array.isArray(item.outline) && item.outline.length <= 4 &&
            item.outline.every(line => typeof line === 'string' && line.length <= 180) ? item.outline : undefined,
        })),
        attachments: message.attachments?.map(file => ({
          ...file,
          image: isRasterImage(file.image) && imageByteSize(file.image) <= MAX_ATTACHMENT_BYTES ? file.image : undefined,
        })),
        steps: message.steps?.map(step => step.status === 'running' && !hasRemoteJob
          ? { ...step, status: 'error' as const, output: 'Interrupted before completion.' }
          : step),
      })),
    }
  })
}
