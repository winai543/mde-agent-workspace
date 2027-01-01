import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type TextareaHTMLAttributes } from 'react'
import type { HLJSApi } from 'highlight.js'
import { highlightSource, loadHighlighter, MAX_HIGHLIGHT_LENGTH } from '../lib/syntax'

function useHighlightedSource(source: string, language?: string) {
  const [highlighter, setHighlighter] = useState<HLJSApi>()
  const deferred = useDeferredValue(source)
  const enabled = Boolean(language) && source.length > 0 && source.length <= MAX_HIGHLIGHT_LENGTH

  useEffect(() => {
    if (!enabled) return
    let mounted = true
    void loadHighlighter().then(engine => {
      if (mounted) setHighlighter(engine)
    }, () => {})
    return () => { mounted = false }
  }, [enabled])

  const html = useMemo(() => enabled && highlighter && language
    ? highlightSource(highlighter, deferred, language) : null, [enabled, highlighter, language, deferred])
  return source === deferred ? html : null
}

function CodeText({ value, html }: { value: string; html: string | null }) {
  // The highlighter escapes the source before inserting its own token spans.
  return html === null ? <code>{value}</code> : <code dangerouslySetInnerHTML={{ __html: html }} />
}

interface CodePreviewProps {
  value: string
  language?: string
  label?: string
  className?: string
  inline?: boolean
}

export function CodePreview({ value, language, label, className = '', inline = false }: CodePreviewProps) {
  const html = useHighlightedSource(value, language)
  if (inline) return html === null ?
    <code className={`syntax-code ${className}`}>{value}</code> :
    <code className={`syntax-code ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
  return (
    <pre aria-label={label} tabIndex={label ? 0 : undefined} className={`syntax-code whitespace-pre-wrap [overflow-wrap:anywhere] ${className}`}>
      <CodeText value={value} html={html} />
    </pre>
  )
}

interface CodeEditorProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'className'> {
  value: string
  language: string
  className?: string
}

export function CodeEditor({ value, language, className = '', onScroll, ...props }: CodeEditorProps) {
  const html = useHighlightedSource(value, language)
  const input = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLPreElement>(null)
  const [composing, setComposing] = useState(false)
  const highlighting = html !== null && !composing

  const syncScroll = () => {
    if (!input.current || !mirror.current) return
    mirror.current.scrollTop = input.current.scrollTop
    mirror.current.scrollLeft = input.current.scrollLeft
  }

  useLayoutEffect(syncScroll, [html, highlighting])

  return (
    <div className={`syntax-code syntax-editor ${className}`} data-highlighted={highlighting || undefined}>
      {highlighting && (
        <pre aria-hidden="true" ref={mirror}>
          <CodeText value={value} html={html} />
          {value.endsWith('\n') && '\u200b'}
        </pre>
      )}
      <textarea
        {...props}
        ref={input}
        value={value}
        wrap="off"
        spellCheck={false}
        autoCapitalize="none"
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onScroll={event => {
          syncScroll()
          onScroll?.(event)
        }}
      />
    </div>
  )
}
