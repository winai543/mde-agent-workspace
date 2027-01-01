import type { HLJSApi } from 'highlight.js'

export const MAX_HIGHLIGHT_LENGTH = 150_000

let loading: Promise<HLJSApi> | undefined

export function loadHighlighter() {
  return loading ??= import('highlight.js/lib/common').then(({ default: highlighter }) => highlighter)
}

export function highlightSource(highlighter: HLJSApi, source: string, language: string) {
  const grammar = language === 'mjml' ? 'xml' : language
  if (source.length > MAX_HIGHLIGHT_LENGTH || !highlighter.getLanguage(grammar)) return null
  return highlighter.highlight(source, { language: grammar, ignoreIllegals: true }).value
}

export function structuredOutputLanguage(source: string) {
  if (source.length > MAX_HIGHLIGHT_LENGTH || !/^\s*[\[{]/.test(source)) return undefined
  try {
    JSON.parse(source)
    return 'json'
  } catch {
    return undefined
  }
}
