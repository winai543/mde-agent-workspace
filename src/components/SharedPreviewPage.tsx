import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Moon,
  Printer,
  Shield,
  Sun,
  Waves,
} from 'lucide-react'
import type { MdeTheme } from '../types'
import type { SharedPreviewPayload } from '../lib/sharePreview'
import { MdeRenderer } from './MdeRenderer'
import { EmailPreview } from './EmailPreview'
import { exportAsMarkdown, printCompiledEmail } from '../lib/mde'

interface SharedPreviewPageProps {
  payload: SharedPreviewPayload
  onImportToWorkspace: (payload: SharedPreviewPayload) => void
  onBackToWorkspace: () => void
}

export function SharedPreviewPage({
  payload,
  onImportToWorkspace,
  onBackToWorkspace,
}: SharedPreviewPageProps) {
  const [theme, setTheme] = useState<MdeTheme>(payload.theme)
  const [allowDemos, setAllowDemos] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [printing, setPrinting] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-app-theme', theme)
  }, [theme])

  const hasDemo = /:{3,}\s+demo\b/.test(payload.markdown)

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 1800)
    } catch {
      // ignore clipboard errors
    }
  }

  const handlePrint = async () => {
    if (payload.category === 'email') {
      setPrinting(true)
      try {
        await printCompiledEmail(payload.markdown, payload.title, theme)
      } finally {
        setPrinting(false)
      }
      return
    }
    window.print()
  }

  return (
    <div
      className="flex min-h-dvh flex-col"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Top Shared Preview Toolbar */}
      <header
        className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 backdrop-blur-sm"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-surface) 92%, transparent)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToWorkspace}
            title="Back to Workspace"
            className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Workspace</span>
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-sm font-semibold">{payload.title}</h1>
              {payload.versionLabel && (
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-ink)',
                  }}
                >
                  {payload.versionLabel}
                </span>
              )}
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                {payload.category}
              </span>
            </div>
            <div className="truncate font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
              {payload.filename} · Shared Preview
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Theme Switcher */}
          <div
            className="flex items-center rounded-lg border p-0.5"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {(
              [
                { id: 'light', icon: Sun, label: 'Light' },
                { id: 'dark', icon: Moon, label: 'Dark' },
                { id: 'ocean', icon: Waves, label: 'Ocean' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id)}
                title={`${label} theme`}
                className="rounded-md p-1 transition-colors"
                style={{
                  backgroundColor: theme === id ? 'var(--bg-surface)' : 'transparent',
                  color: theme === id ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {copiedLink ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedLink ? 'Copied Link' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => exportAsMarkdown(payload.markdown, payload.filename)}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>.md</span>
          </button>

          <button
            type="button"
            disabled={printing}
            onClick={() => void handlePrint()}
            title="Print or Save as PDF"
            className="rounded-lg border p-1.5 hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <Printer className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onImportToWorkspace(payload)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Import to Workspace</span>
          </button>
        </div>
      </header>

      {/* Optional Demo Sandbox Opt-in Notice */}
      {hasDemo && !allowDemos && (
        <div
          className="no-print flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <Shield className="h-4 w-4 shrink-0 text-amber-500" />
            <span>Interactive HTML/JS demos are paused by default on shared links for safety.</span>
          </div>
          <button
            type="button"
            onClick={() => setAllowDemos(true)}
            className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            Enable Demo Sandbox
          </button>
        </div>
      )}

      {/* Document Body */}
      <main className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-8">
        {payload.category === 'email' ? (
          <div className="h-[calc(100dvh-7rem)] overflow-hidden rounded-2xl border" style={{ borderColor: 'var(--border-hairline)' }}>
            <EmailPreview source={payload.markdown} filename={payload.filename} theme={theme} />
          </div>
        ) : (
          <div
            className="rounded-2xl border p-5 sm:p-8"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <MdeRenderer
              source={payload.markdown}
              theme={theme}
              allowDemos={allowDemos}
            />
          </div>
        )}
      </main>
    </div>
  )
}
