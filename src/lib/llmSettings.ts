import type { AgentSettings, LlmProvider } from '../types'

export const defaultModels = {
  builtin: '',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-3.8-flash',
  custom: 'llama3.2',
} satisfies Record<LlmProvider, string>

export const defaultImageModels: Record<LlmProvider, string> = {
  builtin: '',
  openai: 'gpt-image-2.6-flare',
  gemini: 'gemini-3.1-flash-lite-image',
  custom: '',
}

export const customEndpoints = [
  { name: 'Ollama', url: 'http://localhost:11434/v1' },
  { name: 'LM Studio', url: 'http://localhost:1234/v1' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
]

export function getLlmModel(settings: AgentSettings) {
  const model = settings.model.trim() || (settings.provider === 'custom' ? '' : defaultModels[settings.provider])
  return settings.provider === 'gemini' ? model.replace(/^models\//, '') : model
}

export function getImageModel(settings: AgentSettings) {
  const model = settings.imageModelsByProvider?.[settings.provider]?.trim() || defaultImageModels[settings.provider]
  return settings.provider === 'gemini' ? model.replace(/^models\//, '') : model
}

export function switchLlmProvider(settings: AgentSettings, provider: LlmProvider): AgentSettings {
  if (provider === settings.provider) return settings
  return {
    ...settings,
    provider,
    apiKey: '',
    model: settings.modelsByProvider?.[provider] ?? defaultModels[provider],
    modelsByProvider: { ...settings.modelsByProvider, [settings.provider]: settings.model },
  }
}

export function getLlmConnection(settings: AgentSettings) {
  const key = settings.apiKey.trim()
  const model = getLlmModel(settings)
  if (settings.provider === 'gemini') {
    if (!key) throw new Error('Enter a Gemini API key in Settings.')
    const version = settings.geminiApiVersion === 'v1' ? 'v1' : 'v1beta'
    return { baseUrl: `https://generativelanguage.googleapis.com/${version}`, model, headers: { 'x-goog-api-key': key } as Record<string, string> }
  }
  const headers: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {}
  if (settings.provider === 'openai') {
    if (!key) throw new Error('Enter an OpenAI API key in Settings.')
    return { baseUrl: 'https://api.openai.com/v1', model, headers }
  }
  let url: URL
  try {
    url = new URL(settings.baseUrl.trim() || customEndpoints[0].url)
  } catch {
    throw new Error('Enter a Base URL beginning with https:// or http://.')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use a Base URL without credentials, query parameters, or a fragment.')
  }
  if (key && url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Use HTTPS when sending an API key to a remote server.')
  }
  if (url.protocol === 'http:' && typeof location !== 'undefined' && location.protocol === 'https:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('This HTTPS workspace needs an HTTPS endpoint or a loopback address.')
  }
  const path = url.pathname.replace(/\/+$/, '')
  return {
    baseUrl: url.origin + (path ? path.replace(/\/(chat\/completions|images\/(?:generations|edits|models)|models)$/, '') : '/v1'),
    model,
    headers,
  }
}

export async function llmError(response: Response) {
  const info = await response.json().catch(() => null)
  const error = info?.error
  const detail = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : ''
  const hints: Record<number, string> = {
    400: 'Check whether this model supports the selected API and options.',
    401: 'Check the API key.',
    403: 'Check project permissions and model access.',
    404: 'Check the model ID, API version, and Base URL.',
    429: 'Check rate limits, quota, or billing.',
  }
  return { detail, message: [`Provider returned HTTP ${response.status}.`, hints[response.status], detail.slice(0, 350)].filter(Boolean).join(' ') }
}

export async function listLlmModels(settings: AgentSettings, signal?: AbortSignal, images = false) {
  const { baseUrl, headers } = getLlmConnection(settings)
  const gemini = settings.provider === 'gemini'
  const openRouterImages = images && new URL(baseUrl).hostname === 'openrouter.ai'
  const models = new Set<string>()
  const seenPages = new Set<string>()
  let pageToken = ''
  do {
    const url = new URL(baseUrl + (openRouterImages ? '/images/models' : '/models'))
    if (pageToken) url.searchParams.set('pageToken', pageToken)
    const response = await fetch(url, { headers, signal, redirect: 'error' })
    if (!response.ok) throw new Error((await llmError(response)).message)
    const data = await response.json()
    if (gemini) {
      if (!data || (data.models !== undefined && !Array.isArray(data.models))) {
        throw new Error('Gemini did not return a valid model list.')
      }
      for (const item of data.models ?? []) {
        if (typeof item?.name === 'string' && item.supportedGenerationMethods?.includes('generateContent')) {
          const id = item.name.replace(/^models\//, '')
          const imageModel = /^gemini-.*(?:-image(?:-|$)|nano-banana)/i.test(id)
          if (imageModel === images) models.add(id)
        }
      }
    } else {
      if (!Array.isArray(data?.data)) throw new Error('This endpoint did not return an OpenAI-compatible model list.')
      for (const item of data.data) {
        if (typeof item?.id !== 'string') continue
        const imageModel = /^(?:gpt-image-|dall-e-)/.test(item.id)
        if (settings.provider !== 'openai' || imageModel === images) models.add(item.id)
      }
    }
    const next = gemini && typeof data.nextPageToken === 'string' ? data.nextPageToken : ''
    if (next && seenPages.has(next)) throw new Error('The provider returned a repeated model list page.')
    if (next) seenPages.add(next)
    pageToken = next
  } while (pageToken)
  return [...models].sort((a, b) => a.localeCompare(b))
}

export function geminiText(parts: Array<{ text?: string; thought?: boolean }> = []) {
  return parts.filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join('')
}
