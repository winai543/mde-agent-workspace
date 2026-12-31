import type { AgentSettings } from '../types'
import { geminiText, getLlmConnection, llmError } from './llmSettings.ts'

import {
  failedLlmBody, fetchLlm, finishLlmRequest, getResponseIdentity, getResponseStatus, readLlmJson, readLlmUsage,
  type LlmApi, type LlmStage, type LlmUsage, type UsageContext, type UsageStatus,
} from './llmUsage.ts'

export { formatCachedTokens, readLlmUsage } from './llmUsage.ts'
export type { LlmUsage } from './llmUsage.ts'
type LlmFormat = Exclude<LlmApi, 'images'>

export function createLlmClient(settings: AgentSettings, signal?: AbortSignal, stage: LlmStage = 'main', context?: UsageContext) {
  const { baseUrl, model, headers } = getLlmConnection(settings)
  if (!model) throw new Error('Select or enter a model ID in Settings.')
  if (settings.provider === 'gemini' && !/^[\w.-]+$/.test(model)) {
    throw new Error('Enter a valid Gemini model ID in Settings.')
  }
  const format: LlmFormat = settings.provider === 'gemini' ? 'gemini' :
    settings.provider === 'openai' && settings.openaiApiMode === 'responses' ? 'responses' : 'chat'
  const endpoint = format === 'gemini' ? `${baseUrl}/models/${encodeURIComponent(model)}` :
    baseUrl + (format === 'responses' ? '/responses' : '/chat/completions')
  let useDeveloperRole = settings.provider === 'openai' && /^(o\d|gpt-(?:[5-9]|\d{2,})(?:[.-]|$))/.test(model)

  async function request(body: Record<string, unknown>, stream: boolean) {
    const send = () => {
      const messages = body.messages
      const payload = format === 'gemini' ? body : {
        ...body,
        ...(useDeveloperRole && Array.isArray(messages) && messages[0]?.role === 'system' ?
          { messages: [{ ...messages[0], role: 'developer' }, ...messages.slice(1)] } : {}),
        model,
        stream,
        ...(format === 'responses' ? { store: false } : {}),
        ...(settings.provider === 'openai' && format === 'chat' && stream ? { stream_options: { include_usage: true } } : {}),
      }
      const url = format === 'gemini' ?
        endpoint + (stream ? ':streamGenerateContent?alt=sse' : ':generateContent') : endpoint
      return fetchLlm({ ...context, provider: settings.provider, model, api: format, stage }, url, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal,
      })
    }

    try {
      let response = await send()
      if (settings.provider === 'openai' && format === 'chat' && [400, 422].includes(response.status)) {
        const { detail } = await llmError(response.clone())
        const role = useDeveloperRole ? 'developer' : 'system'
        if (new RegExp(`\\b${role}\\b`, 'i').test(detail) &&
            /role/i.test(detail) && /not support|unsupported|invalid value/i.test(detail)) {
          useDeveloperRole = !useDeveloperRole
          response = await send()
        }
      }
      return response
    } catch (error) {
      if (signal?.aborted) throw signal.reason
      if (error instanceof TypeError) throw new Error('Could not reach the provider. Check the endpoint, network, and browser CORS settings.')
      throw error
    }
  }

  async function generate(
    body: Record<string, unknown>,
    onText: (text: string) => void = () => {},
    onStreamFallback?: () => void,
    onUsage?: (usage: LlmUsage) => void,
  ) {
    let response = await request(body, settings.llmStreaming !== false)
    if (!response.ok) {
      const failure = await llmError(response)
      if (settings.llmStreaming === false || ![400, 404, 405, 422, 501].includes(response.status) ||
          !/stream/i.test(failure.detail)) throw new Error(failure.message)
      onStreamFallback?.()
      response = await request(body, false)
      if (!response.ok) throw new Error((await llmError(response)).message)
    }

    if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
      const data = await readLlmJson(format, response, signal)
      const usage = readLlmUsage(format, data)
      if (usage) onUsage?.(usage)
      return readLlmText(format, data)
    }

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    let full = ''
    let latestUsage: LlmUsage | undefined
    let resolvedModel: string | undefined
    let responseId: string | undefined
    let status: UsageStatus = 'incomplete'
    try {
      while (true) {
        const { done, value } = await reader.read()
        buffer += value ?? ''
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = done ? '' : events.pop() ?? ''
        for (const event of events) {
          const payload = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart()).join('\n')
          if (!payload) continue
          if (payload === '[DONE]') {
            status = 'completed'
            return full
          }
          const data = JSON.parse(payload)
          const identity = getResponseIdentity(format, data)
          resolvedModel = identity.resolvedModel ?? resolvedModel
          responseId = identity.responseId ?? responseId
          const usage = readLlmUsage(format, data)
          if (usage) latestUsage = { ...latestUsage, ...usage }
          status = getResponseStatus(format, data) ?? status
          if (format === 'responses' && data.type === 'response.completed') {
            status = 'completed'
            return readLlmText(format, data.response) || full
          }
          const delta = readLlmText(format, data, true)
          if (delta) {
            full += delta
            onText(full)
          }
        }
        if (done) {
          if (format === 'responses') throw new Error('The provider interrupted the response stream.')
          return full
        }
      }
    } catch (error) {
      const failure = failedLlmBody(signal)
      finishLlmRequest(response, {
        ...failure, status: signal?.aborted || status === 'completed' ? failure.status : status,
        usage: latestUsage, resolvedModel, responseId,
      })
      throw error
    } finally {
      finishLlmRequest(response, { status, usage: latestUsage, resolvedModel, responseId })
      if (latestUsage) onUsage?.(latestUsage)
      void reader.cancel().catch(() => {})
    }
  }

  return { model, format, request, generate }
}

// Provider payloads are decoded at the transport boundary.
export function readLlmText(format: LlmFormat, data: any, delta = false): string {
  const response = data.response ?? data
  const reason = format === 'gemini' ?
    data.promptFeedback?.blockReason ?? data.candidates?.[0]?.finishReason :
    format === 'responses' ? response.incomplete_details?.reason : data.choices?.[0]?.finish_reason
  if (reason === 'MAX_TOKENS' || reason === 'max_output_tokens' || reason === 'length') {
    throw new Error('The model reached its output token limit. Try asking for a shorter response.')
  }
  if (['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY',
    'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION', 'content_filter'].includes(reason)) {
    throw new Error('The provider filtered the response. Try revising the prompt.')
  }
  if (data.error || response.error || ['error', 'response.failed', 'response.incomplete'].includes(data.type) ||
      ['failed', 'incomplete'].includes(response.status)) {
    throw new Error('The provider reported an incomplete or failed response.')
  }
  if (format === 'gemini') return geminiText(data.candidates?.[0]?.content?.parts)
  if (format === 'responses') {
    if (delta) return data.type === 'response.output_text.delta' && typeof data.delta === 'string' ? data.delta : ''
    return (response.output ?? []).flatMap((item: any) => item.type === 'message' ? item.content ?? [] : [])
      .filter((part: any) => part.type === 'output_text' && typeof part.text === 'string')
      .map((part: { text: string }) => part.text).join('')
  }
  const text = data.choices?.[0]?.[delta ? 'delta' : 'message']?.content
  return typeof text === 'string' ? text : ''
}

export async function toolRequestRejected(response: Response, canFallback: boolean) {
  if (response.ok) return false
  const failure = await llmError(response)
  if (canFallback && [400, 422, 501].includes(response.status) &&
      /\btools?\b|tool_choice|function.call/i.test(failure.detail) &&
      /unsupported|not support|not implemented|unknown (?:field|parameter)|unrecognized/i.test(failure.detail)) return true
  throw new Error(failure.message)
}

export async function testLlmConnection(settings: AgentSettings, signal?: AbortSignal) {
  const { model, format, generate } = createLlmClient(settings, signal, 'test')
  const prompt = 'Reply with only the word OK.'
  const body = format === 'gemini' ? { contents: [{ role: 'user', parts: [{ text: prompt }] }] } :
    format === 'responses' ? { input: prompt } : { messages: [{ role: 'user', content: prompt }] }
  let streamingRejected = false
  const reply = await generate(body, undefined, () => { streamingRejected = true })
  if (!reply.trim()) throw new Error('The model returned no text. Select a text generation model.')
  return streamingRejected ?
    `${model} generated text. This endpoint responded with streaming off.` :
    `${model} generated text successfully.`
}
