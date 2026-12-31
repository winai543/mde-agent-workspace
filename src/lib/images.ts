import type { RasterImage } from '../types'

export const MAX_ATTACHMENTS = 4
export const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024
const maxGeneratedImageBytes = 24 * 1024 * 1024
const mimeExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const

export function imageExtension(image: RasterImage) {
  return mimeExtensions[image.mimeType]
}

export function imageDataUrl(image: RasterImage) {
  return `data:${image.mimeType};base64,${image.base64}`
}

export function imageByteSize(image: RasterImage) {
  const padding = image.base64.endsWith('==') ? 2 : Number(image.base64.endsWith('='))
  return image.base64.length * 3 / 4 - padding
}

export function isRasterImage(value: unknown): value is RasterImage {
  if (!value || typeof value !== 'object' || !('base64' in value) || !('mimeType' in value)) return false
  return parseRasterImage(value.base64)?.mimeType === value.mimeType
}

export function parseRasterImage(base64: unknown): RasterImage | undefined {
  if (typeof base64 !== 'string' || base64.length > maxGeneratedImageBytes * 4 / 3 ||
      base64.length < 16 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return
  const header = atob(base64.slice(0, 16))
  let mimeType: RasterImage['mimeType']
  if (header.startsWith('\x89PNG\r\n\x1a\n')) mimeType = 'image/png'
  else if (header.startsWith('\xff\xd8\xff')) mimeType = 'image/jpeg'
  else if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') mimeType = 'image/webp'
  else return
  return { base64, mimeType }
}

export async function readRasterFile(file: File): Promise<RasterImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read image.'))
    reader.readAsDataURL(file)
  })
  const image = parseRasterImage(dataUrl.slice(dataUrl.indexOf(',') + 1))
  if (!image) throw new Error('Only PNG, JPEG and WebP images are supported.')
  return image
}

export function imageBlob(image: RasterImage) {
  const bytes = Uint8Array.from(atob(image.base64), char => char.charCodeAt(0))
  return new Blob([bytes], { type: image.mimeType })
}

export function geminiParts(text: string, images: RasterImage[]) {
  return [{ text }, ...images.map(image => ({
    inlineData: { mimeType: image.mimeType, data: image.base64 },
  }))]
}

export function imageMessageContent(format: 'chat' | 'responses', text: string, images: RasterImage[]) {
  if (!images.length) return text
  if (format === 'responses') return [
    { type: 'input_text', text },
    ...images.map(image => ({ type: 'input_image', image_url: imageDataUrl(image), detail: 'auto' })),
  ]
  return [
    { type: 'text', text },
    ...images.map(image => ({ type: 'image_url', image_url: { url: imageDataUrl(image) } })),
  ]
}
