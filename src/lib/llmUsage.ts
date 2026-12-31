import type { LlmProvider } from '../types'

export type LlmApi = 'chat' | 'responses' | 'gemini' | 'images'
export type LlmStage = 'main' | 'planner' | 'suggestions' | 'image' | 'test'
export type UsageStatus = 'unconfirmed' | 'completed' | 'incomplete' | 'failed' | 'cancelled'

export interface LlmUsage {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cachedInputTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
  toolInputTokens?: number
}

export interface UsageContext {
  sessionId?: string
  messageId?: string
}

interface AttemptInfo extends UsageContext {
  provider: LlmProvider
  model: string
  api: LlmApi
  stage: LlmStage
}

export interface UsageRecord extends AttemptInfo {
  id: string
  startedAt: number
  finishedAt?: number
  status: UsageStatus
  httpStatus?: number
  resolvedModel?: string
  responseId?: string
  providerRequestId?: string
  reason?: 'http' | 'network' | 'timeout' | 'response'
  usage?: LlmUsage
}

export const usageFields = [
  'inputTokens', 'outputTokens', 'totalTokens', 'cachedInputTokens', 'cacheWriteTokens', 'reasoningTokens', 'toolInputTokens',
] as const

function tokenCount(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function readLlmUsage(api: LlmApi, data: any): LlmUsage | undefined {
  const fields = api === 'gemini' ? {
    inputTokens: data?.usageMetadata?.promptTokenCount,
    outputTokens: data?.usageMetadata?.candidatesTokenCount,
    totalTokens: data?.usageMetadata?.totalTokenCount,
    cachedInputTokens: data?.usageMetadata?.cachedContentTokenCount,
    cacheWriteTokens: undefined,
    reasoningTokens: data?.usageMetadata?.thoughtsTokenCount,
    toolInputTokens: data?.usageMetadata?.toolUsePromptTokenCount,
  } : undefined
  const usage = (data?.response ?? data)?.usage
  const input = api === 'chat' ? usage?.prompt_tokens_details : usage?.input_tokens_details ?? usage?.prompt_tokens_details
  const output = api === 'chat' ? usage?.completion_tokens_details : usage?.output_tokens_details ?? usage?.completion_tokens_details
  const counts = fields ?? {
    inputTokens: api === 'chat' ? usage?.prompt_tokens : usage?.input_tokens ?? usage?.prompt_tokens,
    outputTokens: api === 'chat' ? usage?.completion_tokens : usage?.output_tokens ?? usage?.completion_tokens,
    totalTokens: usage?.total_tokens,
    cachedInputTokens: input?.cached_tokens,
    cacheWriteTokens: input?.cache_write_tokens,
    reasoningTokens: output?.reasoning_tokens,
    toolInputTokens: undefined,
  }
  const result: LlmUsage = {}
  for (const field of usageFields) {
    const value = tokenCount(counts[field])
    if (value !== undefined) result[field] = value
  }
  return Object.keys(result).length ? result : undefined
}

export function formatCachedTokens({ inputTokens, cachedInputTokens }: LlmUsage) {
  if (cachedInputTokens === undefined) return ''
  return inputTokens === undefined ? `${cachedInputTokens} cached input tokens` :
    `${cachedInputTokens} of ${inputTokens} input tokens cached`
}

export function getResponseStatus(api: LlmApi, data: any): UsageStatus | undefined {
  const response = data?.response ?? data
  const finish = api === 'gemini' ? data?.promptFeedback?.blockReason ?? data?.candidates?.[0]?.finishReason :
    api === 'chat' ? data?.choices?.[0]?.finish_reason : undefined
  if (data?.error || response?.error || data?.type === 'error' || response?.status === 'failed') return 'failed'
  if (response?.status === 'cancelled') return 'cancelled'
  const blocked = api === 'gemini' && data?.promptFeedback?.blockReason && data.promptFeedback.blockReason !== 'BLOCK_REASON_UNSPECIFIED'
  if (response?.status === 'incomplete' || blocked) return 'incomplete'
  if (response?.status === 'completed' || ['stop', 'tool_calls', 'function_call', 'STOP'].includes(finish)) return 'completed'
  if (finish && finish !== 'FINISH_REASON_UNSPECIFIED') return 'incomplete'
}

export function getResponseIdentity(api: LlmApi, data: any) {
  const response = data?.response ?? data
  const model = api === 'gemini' ? data?.modelVersion : response?.model
  const id = api === 'gemini' ? data?.responseId : response?.id
  const identifier = (value: unknown) => typeof value === 'string' && value.length <= 200 ? value : undefined
  return { resolvedModel: identifier(model), responseId: identifier(id) }
}

const change = new EventTarget()
const storeName = 'requests'
let database: Promise<IDBDatabase> | undefined
let channel: BroadcastChannel | undefined
let writeFailed = false

function openUsageStore() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mde-agent-usage', 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(storeName, { keyPath: 'id' }).createIndex('startedAt', 'startedAt')
      }
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close()
          database = undefined
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    }).catch(error => {
      database = undefined
      throw error
    })
  }
  return database
}

function notify() {
  change.dispatchEvent(new Event('update'))
  if (typeof BroadcastChannel === 'function') {
    channel ??= new BroadcastChannel('mde-agent-usage')
    channel.postMessage('update')
  }
}

export function subscribeUsage(listener: () => void) {
  change.addEventListener('update', listener)
  if (typeof BroadcastChannel === 'function') {
    channel ??= new BroadcastChannel('mde-agent-usage')
    channel.addEventListener('message', listener)
  }
  return () => {
    change.removeEventListener('update', listener)
    channel?.removeEventListener('message', listener)
  }
}

export function usageWritesFailed() {
  return writeFailed
}

async function writeRecord(record: UsageRecord, update: boolean) {
  try {
    const db = await openUsageStore()
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite')
      const store = transaction.objectStore(storeName)
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      if (update) {
        const existing = store.getKey(record.id)
        existing.onsuccess = () => {
          if (existing.result !== undefined) store.put(record)
        }
      } else {
        store.add(record)
      }
    })
  } catch {
    writeFailed = true
  }
  notify()
}

export async function listUsageSince(since?: number) {
  const db = await openUsageStore()
  return new Promise<UsageRecord[]>((resolve, reject) => {
    const request = db.transaction(storeName).objectStore(storeName).index('startedAt')
      .getAll(since === undefined ? undefined : IDBKeyRange.lowerBound(since))
    request.onsuccess = () => resolve(request.result.reverse())
    request.onerror = () => reject(request.error)
  })
}

export async function clearUsage() {
  const db = await openUsageStore()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readwrite')
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
    transaction.objectStore(storeName).clear()
  })
  writeFailed = false
  notify()
}

type AttemptResult = Pick<UsageRecord, 'status' | 'reason' | 'usage' | 'resolvedModel' | 'responseId'>
const attempts = new WeakMap<Response, (result: AttemptResult) => void>()

export function finishLlmRequest(response: Response, result: AttemptResult) {
  const complete = attempts.get(response)
  if (!complete) return
  attempts.delete(response)
  complete(result)
}

export async function fetchLlm(info: AttemptInfo, url: string, init: RequestInit) {
  init.signal?.throwIfAborted()
  if (typeof indexedDB === 'undefined') return fetch(url, init)

  const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('')
  const record: UsageRecord = { ...info, id, startedAt: Date.now(), status: 'unconfirmed' }
  const saved = writeRecord(record, false)
  const finish = (result: AttemptResult, response?: Response) => {
    const final = { ...record, ...result, httpStatus: response?.status, finishedAt: Date.now(),
      providerRequestId: response?.headers.get('x-request-id')?.slice(0, 200),
    }
    void saved.then(() => writeRecord(final, true))
  }

  try {
    const response = await fetch(url, init)
    if (!response.ok) {
      const data = await response.clone().json().catch(() => null)
      finish({ status: 'failed', reason: 'http', usage: readLlmUsage(info.api, data), ...getResponseIdentity(info.api, data) }, response)
    } else {
      attempts.set(response, result => finish(result, response))
    }
    return response
  } catch (error) {
    finish(init.signal?.reason?.name === 'TimeoutError' ? { status: 'failed', reason: 'timeout' } :
      init.signal?.aborted ? { status: 'cancelled' } : { status: 'failed', reason: 'network' })
    throw error
  }
}

export function failedLlmBody(signal?: AbortSignal | null): AttemptResult {
  if (signal?.reason?.name === 'TimeoutError') return { status: 'failed', reason: 'timeout' }
  if (signal?.aborted) return { status: 'cancelled' }
  return { status: 'failed', reason: 'response' }
}

export async function readLlmJson(api: LlmApi, response: Response, signal?: AbortSignal) {
  try {
    const data = await response.json()
    finishLlmRequest(response, {
      status: getResponseStatus(api, data) ?? 'completed', usage: readLlmUsage(api, data), ...getResponseIdentity(api, data),
    })
    return data
  } catch (error) {
    finishLlmRequest(response, failedLlmBody(signal))
    throw error
  }
}

export function summarizeUsage(records: UsageRecord[]) {
  const totals = Object.fromEntries(usageFields.map(key => [key, { tokens: 0, reported: 0 }])) as
    Record<keyof LlmUsage, { tokens: number; reported: number }>
  for (const record of records) {
    for (const key of usageFields) {
      const value = record.usage?.[key]
      if (value === undefined) continue
      totals[key].tokens += value
      totals[key].reported++
    }
  }
  return totals
}
