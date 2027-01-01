import type { Artifact, MdeTheme } from '../types'

export interface SharedPreviewPayload {
  v: 1
  title: string
  filename: string
  category: Exclude<Artifact['category'], 'image'>
  theme: MdeTheme
  versionLabel?: string
  markdown: string
  sharedAt: number
}

const SHARE_HASH_PREFIX = '#share='
const MAX_SHARE_URL_CHARS = 32000

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

async function compressBytes(input: Uint8Array): Promise<{ compressed: boolean; bytes: Uint8Array }> {
  if (typeof CompressionStream === 'undefined') {
    return { compressed: false, bytes: input }
  }
  const stream = new CompressionStream('deflate-raw')
  // Start reading BEFORE writing/closing to avoid backpressure deadlock on multi-KB documents
  const readPromise = new Response(stream.readable).arrayBuffer()
  const writer = stream.writable.getWriter()
  await writer.write(new Uint8Array(input))
  await writer.close()
  const buf = await readPromise
  return { compressed: true, bytes: new Uint8Array(buf) }
}

async function decompressBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress shared preview links.')
  }
  const stream = new DecompressionStream('deflate-raw')
  const readPromise = new Response(stream.readable).arrayBuffer()
  const writer = stream.writable.getWriter()
  await writer.write(new Uint8Array(input))
  await writer.close()
  const buf = await readPromise
  return new Uint8Array(buf)
}

export async function encodeSharedPreview(
  payload: Omit<SharedPreviewPayload, 'v' | 'sharedAt'>,
): Promise<{ ok: true; hash: string; url: string } | { ok: false; error: string }> {
  const full: SharedPreviewPayload = {
    v: 1,
    ...payload,
    sharedAt: Date.now(),
  }
  const rawBytes = new TextEncoder().encode(JSON.stringify(full))
  const { compressed, bytes } = await compressBytes(rawBytes)
  const prefix = compressed ? 'z.' : 'u.'
  const hash = `${SHARE_HASH_PREFIX}${prefix}${bytesToBase64Url(bytes)}`

  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${window.location.search}`
      : ''
  const url = `${base}${hash}`

  if (url.length > MAX_SHARE_URL_CHARS) {
    return {
      ok: false,
      error: 'This document is too large for a URL share link. Use Files → Standalone .html instead.',
    }
  }
  return { ok: true, hash, url }
}

export async function decodeSharedPreview(hash: string): Promise<SharedPreviewPayload | null> {
  if (!hash || !hash.startsWith(SHARE_HASH_PREFIX)) return null
  const body = hash.slice(SHARE_HASH_PREFIX.length).trim()
  if (!body) return null

  const mode = body.slice(0, 2)
  const encoded = mode === 'z.' || mode === 'u.' ? body.slice(2) : body
  const rawBytes = base64UrlToBytes(encoded)
  const jsonBytes = mode === 'z.' ? await decompressBytes(rawBytes) : rawBytes
  const parsed = JSON.parse(new TextDecoder().decode(jsonBytes)) as Partial<SharedPreviewPayload>

  if (
    !parsed ||
    typeof parsed.markdown !== 'string' ||
    typeof parsed.title !== 'string' ||
    typeof parsed.filename !== 'string'
  ) {
    return null
  }

  const category = ['dashboard', 'presentation', 'report', 'architecture', 'demo', 'email'].includes(
    String(parsed.category),
  )
    ? (parsed.category as SharedPreviewPayload['category'])
    : 'report'
  const theme: MdeTheme =
    parsed.theme === 'dark' || parsed.theme === 'ocean' ? parsed.theme : 'light'

  return {
    v: 1,
    title: parsed.title,
    filename: parsed.filename,
    category,
    theme,
    versionLabel: typeof parsed.versionLabel === 'string' ? parsed.versionLabel : undefined,
    markdown: parsed.markdown,
    sharedAt: typeof parsed.sharedAt === 'number' ? parsed.sharedAt : Date.now(),
  }
}
