import type { AgentSettings, RasterImage } from '../types'
import { geminiParts, imageBlob, imageDataUrl, imageExtension, parseRasterImage } from './images.ts'
import { readLlmText } from './llmClient.ts'
import { getImageModel, getLlmConnection, llmError } from './llmSettings.ts'
import { fetchLlm, readLlmJson, type UsageContext } from './llmUsage.ts'

export async function generateLlmImages(
  settings: AgentSettings,
  prompt: string,
  references: RasterImage[],
  signal?: AbortSignal,
  context?: UsageContext,
) {
  if (settings.provider === 'builtin') throw new Error('Connect an image generation provider in Settings.')
  const model = getImageModel(settings)
  if (!model) throw new Error('Select or enter an image model ID in Settings.')

  const { baseUrl, headers } = getLlmConnection(settings)
  const gemini = settings.provider === 'gemini'
  const api = gemini ? 'gemini' : 'images'
  const openRouter = new URL(baseUrl).hostname === 'openrouter.ai'
  const legacyOpenAi = settings.provider === 'openai' && model.startsWith('dall-e-')
  let endpoint = baseUrl + '/images/generations'
  let body: Record<string, unknown> | FormData = { model, prompt }

  if (gemini) {
    if (!/^[\w.-]+$/.test(model)) throw new Error('Enter a valid Gemini image model ID in Settings.')
    endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`
    body = {
      contents: [{ role: 'user', parts: geminiParts(prompt, references) }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    }
  } else if (openRouter) {
    body = {
      ...body,
      response_format: 'b64_json',
      ...(references.length ? { input_references: references.map(image => ({
        type: 'image_url', image_url: { url: imageDataUrl(image) },
      })) } : {}),
    }
  } else if (references.length) {
    if (legacyOpenAi && model !== 'dall-e-2') throw new Error('This image model cannot edit reference images. Select an editing-capable model.')
    if (legacyOpenAi && (references.length !== 1 || references[0].mimeType !== 'image/png')) {
      throw new Error('DALL·E 2 editing requires one PNG reference image.')
    }
    endpoint = baseUrl + '/images/edits'
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    if (settings.provider === 'custom' || legacyOpenAi) form.set('response_format', 'b64_json')
    references.forEach((image, index) => {
      form.append(legacyOpenAi ? 'image' : 'image[]', imageBlob(image), `reference-${index + 1}.${imageExtension(image)}`)
    })
    body = form
  } else if (settings.provider === 'custom' || legacyOpenAi) {
    body = { ...body, response_format: 'b64_json' }
  }

  const serialized = body instanceof FormData ? body : JSON.stringify(body)
  let response: Response
  try {
    response = await fetchLlm({ ...context, provider: settings.provider, model, api, stage: 'image' }, endpoint, {
      method: 'POST',
      body: serialized,
      headers: typeof serialized === 'string' ? { ...headers, 'Content-Type': 'application/json' } : headers,
      redirect: 'error',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    if (error instanceof TypeError) throw new Error('Could not reach the image provider. Check the endpoint, network, and browser CORS settings.')
    throw error
  }
  if (!response.ok) throw new Error((await llmError(response)).message)

  const data = await readLlmJson(api, response, signal)
  const text = gemini ? readLlmText('gemini', data) : ''
  const payloads: unknown[] = gemini ?
    (data.candidates?.[0]?.content?.parts ?? [])
      .filter((part: { thought?: boolean }) => !part.thought)
      .map((part: { inlineData?: { data?: string } }) => part.inlineData?.data) :
    (data.data ?? []).map((item: { b64_json?: string }) => item.b64_json)
  const images = payloads.map(parseRasterImage).filter((image): image is RasterImage => image !== undefined)
  if (!images.length) {
    throw new Error(text ?
      'The model returned text only. Try a prompt that asks for an image and check the image model ID.' :
      'The provider returned no supported image data. Check that the model returns PNG, JPEG, or WebP as base64.')
  }
  return { images, model }
}
