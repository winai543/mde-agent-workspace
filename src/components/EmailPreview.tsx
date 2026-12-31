import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Monitor,
  Smartphone,
} from 'lucide-react'
import type { MdeTheme } from '../types'
import {
  compileEmailPreview,
  downloadFile,
  type CompiledEmailResult,
} from '../lib/mde'

interface EmailPreviewProps {
  source: string
  filename: string
  theme: MdeTheme
}

type EmailSubView = 'rendered' | 'mjml' | 'html'
type ViewportMode = 'desktop' | 'mobile'

export function EmailPreview({ source, filename, theme }: EmailPreviewProps) {
  const [compiled, setCompiled] = useState<CompiledEmailResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [subView, setSubView] = useState<EmailSubView>('rendered')
  const [viewport, setViewport] = useState<ViewportMode>('desktop')
  const [showMetaDetails, setShowMetaDetails] = useState(false)
  const [copiedKind, setCopiedKind] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)

    compileEmailPreview(source, theme)
      .then((res) => {
        if (!active) return
        setCompiled(res)
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Unable to compile email')
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [source, theme])

  const baseName = filename.replace(/\.md$/i, '')

  const handleCopy = async (content: string, kind: string) => {
    if (!content) return
    await navigator.clipboard.writeText(content)
    setCopiedKind(kind)
    setTimeout(() => setCopiedKind(null), 1600)
  }

  if (loading && !compiled) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--accent)' }} />
        <span>Compiling email via MDE MJML Renderer...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-4">
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300">
          <div className="font-semibold">Email compilation error</div>
          <div className="mt-1 font-mono">{error}</div>
        </div>
      </div>
    )
  }

  if (!compiled) return null

  return (
    <div className="flex h-full flex-col">
      {/* Compact Single-Row Email Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Left: Compact Sub-View Segmented Control + Viewport Toggle */}
        <div className="flex items-center gap-1.5 min-w-0">
          <div
            className="flex items-center rounded-lg p-0.5"
            style={{ backgroundColor: 'var(--bg-hover)' }}
          >
            {(
              [
                { id: 'rendered', label: 'Preview', icon: Mail },
                { id: 'mjml', label: 'MJML', icon: Code2 },
                { id: 'html', label: 'HTML', icon: Code2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = subView === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubView(id)}
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-all"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>

          {subView === 'rendered' && (
            <div
              className="flex items-center rounded-lg border p-0.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                title="Desktop (660px)"
                aria-pressed={viewport === 'desktop'}
                className="rounded-md p-1 transition-colors"
                style={{
                  backgroundColor: viewport === 'desktop' ? 'var(--accent-soft)' : 'transparent',
                  color: viewport === 'desktop' ? 'var(--accent-ink)' : 'var(--text-muted)',
                }}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                title="Mobile (375px)"
                aria-pressed={viewport === 'mobile'}
                className="rounded-md p-1 transition-colors"
                style={{
                  backgroundColor: viewport === 'mobile' ? 'var(--accent-soft)' : 'transparent',
                  color: viewport === 'mobile' ? 'var(--accent-ink)' : 'var(--text-muted)',
                }}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Compact Copy & Download Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => handleCopy(subView === 'mjml' ? compiled.mjml : compiled.html, 'code')}
            title={subView === 'mjml' ? 'Copy MJML' : 'Copy Email HTML'}
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {copiedKind === 'code' ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">Copy</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(compiled.mjml, `${baseName}.mjml`, 'application/xml;charset=utf-8')
            }
            title="Download .mjml template"
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <Download className="h-3 w-3" />
            <span>.mjml</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadFile(compiled.html, `${baseName}-email.html`, 'text/html;charset=utf-8')
            }
            title="Download compiled Email HTML"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Download className="h-3 w-3" />
            <span>.html</span>
          </button>
        </div>
      </div>

      {/* Slim Collapsible Email Envelope Strip */}
      <div
        className="border-b px-3 py-2 text-xs"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowMetaDetails((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            {showMetaDetails ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            )}
            <span className="truncate font-semibold">{compiled.meta.title}</span>
          </button>

          {compiled.diagnostics.length === 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3" />
              Ready
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              {compiled.diagnostics.length}
            </span>
          )}
        </div>

        {showMetaDetails && (
          <div
            className="mt-2 space-y-1 border-t pt-2 pl-5 text-[11px]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {compiled.meta.preview && (
              <div>
                <strong style={{ color: 'var(--text-muted)' }}>Preview:</strong> {compiled.meta.preview}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
              <span>
                <strong style={{ color: 'var(--text-muted)' }}>From:</strong> MDE Agent &lt;updates@mde-agent.app&gt;
              </span>
              <span>
                <strong style={{ color: 'var(--text-muted)' }}>To:</strong> team@company.com
              </span>
              {compiled.meta.webUrl && (
                <a
                  href={compiled.meta.webUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 underline"
                  style={{ color: 'var(--accent)' }}
                >
                  Web version <ExternalLink className="h-2.5 w-2.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Content Area */}
      <div
        className="flex-1 overflow-y-auto"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        {subView === 'rendered' && (
          <div
            role="region"
            aria-label="Email preview. Scroll horizontally on narrow screens."
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <div className="flex w-max min-w-full justify-center p-3 sm:p-4">
              <div
                className="shrink-0 overflow-hidden rounded-xl border bg-white shadow-sm"
                style={{
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <iframe
                  title={`Email preview: ${compiled.meta.title}`}
                  srcDoc={compiled.html}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  className="block border-0"
                  style={{ width: viewport === 'mobile' ? 375 : 660, minHeight: 680, height: '78vh' }}
                />
              </div>
            </div>
          </div>
        )}

        {subView === 'mjml' && (
          <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
            {compiled.mjml}
          </pre>
        )}

        {subView === 'html' && (
          <pre className="p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
            {compiled.html}
          </pre>
        )}
      </div>

      {/* MJML Compiler Diagnostics Footer */}
      {compiled.diagnostics.length > 0 && (
        <div
          className="border-t px-3 py-2 space-y-1"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="text-[11px] font-semibold text-amber-600">
            MJML Diagnostics ({compiled.diagnostics.length})
          </div>
          {compiled.diagnostics.map((d, i) => (
            <div key={`${d.line}-${i}`} className="font-mono text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              Line {d.line}: [{d.code}] {d.message}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
