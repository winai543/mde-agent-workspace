import type { TaskSession } from '../types'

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
  }).map(session => ({
    ...session,
    status: session.status === 'running' ? 'error' : session.status,
    messages: session.messages.map(message => ({
      ...message,
      isStreaming: false,
      steps: message.steps?.map(step => step.status === 'running'
        ? { ...step, status: 'error' as const, output: 'Interrupted before completion.' }
        : step),
    })),
  }))
}
