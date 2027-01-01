import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Mail,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  RotateCcw,
  Share2,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { DirectiveDiagnostic } from '@winai/mde'
import type { AgentStep, Artifact, MdeTheme } from '../types'
import { MdeRenderer } from './MdeRenderer'
import { EmailPreview } from './EmailPreview'
import { OptionPicker } from './OptionPicker'
import { CodeEditor, CodePreview } from './SyntaxCode'
import { structuredOutputLanguage } from '../lib/syntax'
import { imageByteSize, imageDataUrl } from '../lib/images'
import { encodeSharedPreview } from '../lib/sharePreview'
import {
  exportAsHtml,
  exportAsMarkdown,
  exportAsMjml,
  exportCompiledEmailHtml,
  printCompiledEmail,
  validateMde,
} from '../lib/mde'

export type WorkspaceTab = 'preview' | 'email' | 'source' | 'log' | 'files'

interface WorkspacePanelProps {
  artifacts: Artifact[]
  activeArtifactId: string | null
  steps: AgentStep[]
  isRunning: boolean
  theme: MdeTheme
  allowDemos: boolean
  tab: WorkspaceTab
  isMaximized: boolean
  onChangeTab: (tab: WorkspaceTab) => void
  onSelectArtifact: (id: string) => void
  onUpdateArtifactMarkdown: (id: string, markdown: string) => void
  onRestoreArtifactVersion?: (id: string, markdown: string, versionLabel: string) => void
  onAttachImage: (artifact: Artifact) => void
  onCreateArtifact: (title: string, filename: string, markdown: string) => void
  onRenameArtifact?: (id: string, title: string, filename: string) => void
  onDuplicateArtifact?: (id: string) => void
  onDeleteArtifact?: (id: string) => void
  onToggleMaximize: () => void
  onClose: () => void
}

export function WorkspacePanel({
  artifacts,
  activeArtifactId,
  steps,
  isRunning,
  theme,
  allowDemos,
  tab,
  isMaximized,
  onChangeTab,
  onSelectArtifact,
  onUpdateArtifactMarkdown,
  onRestoreArtifactVersion,
  onCreateArtifact,
  onRenameArtifact,
  onDuplicateArtifact,
  onDeleteArtifact,
  onAttachImage,
  onToggleMaximize,
  onClose,
}: WorkspacePanelProps) {
  const [copied, setCopied] = useState(false)
  const [exportingHtml, setExportingHtml] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [shareBanner, setShareBanner] = useState<{
    url: string
    filename: string
    versionLabel: string
    copied: boolean
  } | null>(null)
  const [replay, setReplay] = useState<{ artifactId: string; stepId: string } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [replayScope, setReplayScope] = useState<'file' | 'all'>('file')
  const [editingArtId, setEditingArtId] = useState<string | null>(null)
  const [editArtTitle, setEditArtTitle] = useState('')
  const [editArtFile, setEditArtFile] = useState('')

  const activeArtifact =
    artifacts.find((a) => a.id === activeArtifactId) ??
    artifacts[artifacts.length - 1] ??
    null

  const replayIndex = replay && replay.artifactId === activeArtifact?.id
    ? steps.findIndex(step => step.id === replay.stepId && step.snapshotMarkdown !== undefined)
    : -1
  const replayStep = steps[replayIndex]
  const displayedMarkdown = replayStep?.snapshotMarkdown ?? activeArtifact?.markdown ?? ''

  const replayMeta = useMemo(() => {
    let prevSnap: string | undefined
    let versionSeq = 0
    const stepMeta = steps.map((s) => {
      const hasSnapshot = s.snapshotMarkdown !== undefined
      const isChangedSnapshot = hasSnapshot && s.snapshotMarkdown !== prevSnap
      if (hasSnapshot) prevSnap = s.snapshotMarkdown
      const version = isChangedSnapshot ? ++versionSeq : hasSnapshot ? versionSeq : 0
      return { hasSnapshot, isChangedSnapshot, version }
    })
    return { stepMeta, totalVersions: versionSeq }
  }, [steps])

  const activeVersionNum =
    replayIndex >= 0 ? replayMeta.stepMeta[replayIndex]?.version || 0 : replayMeta.totalVersions
  const currentVersionLabel = replayStep
    ? activeVersionNum
      ? `v${activeVersionNum}`
      : `Step ${replayIndex + 1}`
    : replayMeta.totalVersions > 0
      ? `v${replayMeta.totalVersions} · Live`
      : 'Live'

  const handleShareArtifact = async (
    art: Artifact,
    markdown: string,
    versionLabel: string,
  ) => {
    if (art.category === 'image') {
      setExportNotice('Image artifacts cannot be shared via URL hash. Download the image instead.')
      return
    }
    try {
      const encoded = await encodeSharedPreview({
        title: art.title,
        filename: art.filename,
        category: art.category,
        theme,
        versionLabel,
        markdown,
      })
      if (!encoded.ok) {
        setExportNotice(encoded.error)
        return
      }
      let copiedOk = false
      try {
        await navigator.clipboard.writeText(encoded.url)
        copiedOk = true
      } catch {
        // Clipboard may be blocked; user can still copy/open from banner
      }
      setShareBanner({
        url: encoded.url,
        filename: art.filename,
        versionLabel,
        copied: copiedOk,
      })
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Unable to create share link.')
    }
  }

  const diagnostics: DirectiveDiagnostic[] = useMemo(() => {
    if (!displayedMarkdown) return []
    return validateMde(displayedMarkdown)
  }, [displayedMarkdown])

  const isEmailArtifact = activeArtifact?.category === 'email'
  const activeImage = activeArtifact?.image
  const effectiveTab: WorkspaceTab =
    isEmailArtifact && tab === 'preview'
      ? 'email'
      : (!isEmailArtifact && tab === 'email') || (activeImage && tab === 'source')
        ? 'preview'
        : tab

  const handleCopySource = async () => {
    if (!displayedMarkdown) return
    await navigator.clipboard.writeText(displayedMarkdown)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const handlePrint = async () => {
    if (!activeArtifact) return
    if (!isEmailArtifact) {
      window.print()
      return
    }
    setPrinting(true)
    setExportNotice(null)
    try {
      await printCompiledEmail(displayedMarkdown, activeArtifact.title, theme)
    } catch (error) {
      setExportNotice(error instanceof Error ? error.message : 'Could not print the email.')
    } finally {
      setPrinting(false)
    }
  }

  const handleExportMd = (art: Artifact) => {
    exportAsMarkdown(art.markdown, art.filename)
    setExportNotice(`Downloaded ${art.filename}`)
    setTimeout(() => setExportNotice(null), 2400)
  }

  const handleExportHtml = async (art: Artifact) => {
    setExportingHtml(true)
    try {
      await exportAsHtml(art.markdown, art.title, art.filename, theme, allowDemos)
      setExportNotice(`Exported HTML for "${art.title}"`)
      setTimeout(() => setExportNotice(null), 2400)
    } catch (error) {
      setExportNotice(`HTML export failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setExportingHtml(false)
    }
  }

  const handleExportMjml = async (art: Artifact) => {
    try {
      const res = await exportAsMjml(art.markdown, art.filename, theme)
      setExportNotice(`Exported MJML (${res.diagnostics.length} compiler notice(s))`)
      setTimeout(() => setExportNotice(null), 2800)
    } catch (err) {
      setExportNotice(
        `MJML compilation failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      )
      setTimeout(() => setExportNotice(null), 2800)
    }
  }

  const handleExportEmailHtml = async (art: Artifact) => {
    try {
      const res = await exportCompiledEmailHtml(art.markdown, art.filename, theme)
      setExportNotice(`Exported compiled Email HTML (${res.diagnostics.length} notice(s))`)
      setTimeout(() => setExportNotice(null), 2800)
    } catch (err) {
      setExportNotice(
        `Email HTML export failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      )
      setTimeout(() => setExportNotice(null), 2800)
    }
  }

  const handleTaskToggle = (detail: { line: number; checked: boolean }) => {
    if (!activeArtifact || replayStep !== undefined) return
    const lines = activeArtifact.markdown.split('\n')
    const idx = detail.line - 1
    if (idx < 0 || idx >= lines.length) return
    const updated = lines[idx].replace(
      /^(\s*[-*+]\s+\[)[ xX](\])/,
      detail.checked ? '$1x$2' : '$1 $2',
    )
    if (updated !== lines[idx]) {
      lines[idx] = updated
      onUpdateArtifactMarkdown(activeArtifact.id, lines.join('\n'))
    }
  }

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof Eye; badge?: number }> = [
    isEmailArtifact
      ? { id: 'email', label: 'Email', icon: Mail }
      : { id: 'preview', label: 'Preview', icon: Eye },
    ...(activeImage ? [] : [{ id: 'source' as const, label: 'Source', icon: Code2, badge: diagnostics.length || undefined }]),
    { id: 'log', label: 'Log', icon: Terminal, badge: steps.length || undefined },
    { id: 'files', label: 'Files', icon: FolderOpen, badge: artifacts.length },
  ]

  const lineCount = displayedMarkdown ? displayedMarkdown.split('\n').length : 0

  return (
    <section
      className="workspace-panel flex h-full flex-col border-l transition-all"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Unified Compact Header + Smart Segmented Tabs (Single Row) */}
      <div
        className="no-print flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2.5"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Left: Compact Segmented Tabs (always visible, never clipped) */}
        <div className="flex min-w-0 items-center gap-1.5">
          {isRunning && (
            <span
              title="Agent running"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-ink)',
              }}
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </span>
          )}

          {isMaximized && (
            <button
              type="button"
              onClick={onToggleMaximize}
              title="Restore split view and show Chat"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors hover:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Minimize2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>Show Chat</span>
            </button>
          )}

          <div
            className="flex items-center gap-0.5 rounded-lg p-0.5 overflow-x-auto"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {tabs.map(({ id, label, icon: Icon, badge }) => {
              const active = effectiveTab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeTab(id)}
                  className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-all"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                  {badge !== undefined && (
                    <span
                      className="rounded-full px-1 text-[10px] font-semibold leading-tight"
                      style={{
                        backgroundColor:
                          id === 'source' ? 'rgba(245,158,11,0.18)' : 'var(--accent-soft)',
                        color: id === 'source' ? '#b45309' : 'var(--accent-ink)',
                      }}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Right: Compact File Switcher + Status + Share + Actions Menu + Close */}
        <div className="relative flex shrink-0 items-center gap-1">
          {artifacts.length > 1 && (
            <div className="hidden max-w-32 2xl:block">
              <OptionPicker
                label="Workspace file"
                compact
                value={activeArtifact?.id ?? ''}
                options={artifacts.map(artifact => ({ id: artifact.id, label: artifact.filename }))}
                onChange={(id) => {
                  setReplay(null)
                  onSelectArtifact(id)
                }}
              />
            </div>
          )}

          {activeArtifact && (
            diagnostics.length === 0 ? (
              <span
                title="All MDE directives valid"
                className="inline-flex items-center justify-center rounded-md p-1 text-emerald-600 dark:text-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onChangeTab('source')}
                title="View MDE Validator diagnostics"
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-amber-600"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{diagnostics.length}</span>
              </button>
            )
          )}

          {activeArtifact && !activeArtifact.image && (
            <button
              type="button"
              onClick={() =>
                void handleShareArtifact(activeArtifact, displayedMarkdown, currentVersionLabel)
              }
              title={`Share preview link (${currentVersionLabel})`}
              aria-label="Share preview link"
              className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Consolidated More Actions Menu */}
          <button
            type="button"
            onClick={() => setActionsOpen((v) => !v)}
            title="More document actions (Copy, Print, Export, Maximize)"
            aria-label="More document actions"
            className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              color: actionsOpen ? 'var(--accent)' : 'var(--text-muted)',
              backgroundColor: actionsOpen ? 'var(--accent-soft)' : 'transparent',
            }}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>

          {actionsOpen && (
            <div
              className="absolute top-10 right-0 z-40 w-52 overflow-hidden rounded-xl border p-1 shadow-xl"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              {activeArtifact && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      handleCopySource()
                      setActionsOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />}
                    <span>Copy MDE Markdown</span>
                  </button>

                  <button
                    type="button"
                    disabled={printing}
                    onClick={() => {
                      setActionsOpen(false)
                      void handlePrint()
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    <Printer className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                    <span>Print / Save as PDF</span>
                  </button>

                  {!activeArtifact.image && (
                    <>
                      <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
                      <button
                        type="button"
                        onClick={() => {
                          handleExportMd(activeArtifact)
                          setActionsOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <FileText className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                        <span>Download .md</span>
                      </button>

                      {isEmailArtifact ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActionsOpen(false)
                            void handleExportEmailHtml(activeArtifact)
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                        >
                          <Download className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                          <span>Download Email .html</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={exportingHtml}
                          onClick={() => {
                            setActionsOpen(false)
                            void handleExportHtml(activeArtifact)
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)] disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                          <span>Download Standalone .html</span>
                        </button>
                      )}
                    </>
                  )}
                  <div className="my-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  onToggleMaximize()
                  setActionsOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
              >
                {isMaximized ? (
                  <Minimize2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                )}
                <span>{isMaximized ? 'Restore Split View' : 'Maximize Workspace'}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            title="Close workspace"
            className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Export Notice Banner */}
      {exportNotice && (
        <div
          role="status"
          className="no-print flex items-center justify-between border-b px-3 py-1.5 text-xs font-medium"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent-ink)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <span>{exportNotice}</span>
          <button type="button" onClick={() => setExportNotice(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Share Link Banner */}
      {shareBanner && (
        <div
          role="status"
          className="no-print flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent-ink)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <Share2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-medium">
              {shareBanner.copied ? 'Share link copied' : 'Share link ready'} ·{' '}
              <code className="font-mono">{shareBanner.filename}</code> ({shareBanner.versionLabel})
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareBanner.url)
                  setShareBanner((prev) => (prev ? { ...prev, copied: true } : prev))
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </button>
            <a
              href={shareBanner.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <ExternalLink className="h-3 w-3" />
              <span>Open</span>
            </a>
            <button type="button" onClick={() => setShareBanner(null)} aria-label="Close share banner">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {replayStep && (
        <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
          <span role="status">
            Replaying {activeVersionNum ? <strong>v{activeVersionNum} · </strong> : ''}step {replayIndex + 1}:{' '}
            <strong>{replayStep.title}</strong>
          </span>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {activeArtifact && !activeArtifact.image && replayStep.snapshotMarkdown !== undefined && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = activeArtifact.id
                    if (onRestoreArtifactVersion) {
                      onRestoreArtifactVersion(targetId, replayStep.snapshotMarkdown!, currentVersionLabel)
                    } else {
                      onUpdateArtifactMarkdown(targetId, replayStep.snapshotMarkdown!)
                    }
                    setReplay(null)
                    setExportNotice(`Restored ${currentVersionLabel} as the latest Live version.`)
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restore as latest</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleShareArtifact(activeArtifact, displayedMarkdown, currentVersionLabel)
                  }
                  className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <Share2 className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                  <span>Share {currentVersionLabel}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setReplay(null)}
              className="shrink-0 font-semibold text-[var(--accent-ink)] underline"
            >
              Back to latest
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="workspace-body flex-1 overflow-y-auto">
        {(activeArtifact || effectiveTab === 'preview') && (
          <div className={`workspace-print-content p-4 sm:p-6 ${effectiveTab === 'preview' ? '' : 'hidden'}`}>
            {activeImage && activeArtifact ? (
              <figure className="space-y-3">
                <img
                  src={imageDataUrl(activeImage)}
                  alt={activeArtifact.title}
                  className="workspace-print-image mx-auto block max-h-[70dvh] max-w-full rounded-xl object-contain"
                />
                <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="break-all" style={{ color: 'var(--text-muted)' }}>{activeArtifact.filename}</span>
                  <div className="no-print flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onAttachImage(activeArtifact)}
                      disabled={isRunning}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    >
                      <Paperclip className="h-3.5 w-3.5" /> Attach to chat
                    </button>
                    <a
                      href={imageDataUrl(activeImage)}
                      download={activeArtifact.filename}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 hover:bg-[var(--bg-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" /> Download image
                    </a>
                  </div>
                </figcaption>
              </figure>
            ) : displayedMarkdown ? (
              <MdeRenderer
                source={displayedMarkdown}
                theme={theme}
                allowDemos={allowDemos}
                anchorPrefix={`ws-${activeArtifact?.id ?? 'live'}-`}
                variant="workspace"
                onTaskChange={handleTaskToggle}
              />
            ) : (
              <div
                className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <FileCode2 className="mb-2 h-7 w-7 opacity-40" />
                <div className="text-sm font-medium">No artifact in Workspace yet</div>
                <div className="mt-1 text-xs">
                  Send a prompt to generate interactive dashboards, slides, diagrams, or demos.
                </div>
              </div>
            )}
          </div>
        )}

        {effectiveTab === 'email' && (
          displayedMarkdown ? (
            <EmailPreview
              source={displayedMarkdown}
              filename={activeArtifact?.filename ?? 'email.md'}
              theme={theme}
            />
          ) : (
            <div className="flex h-64 flex-col items-center justify-center p-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              <Mail className="mb-2 h-7 w-7 opacity-40" />
              No email content to preview yet
            </div>
          )
        )}

        {effectiveTab === 'source' && (
          <div className="flex h-full flex-col">
            <div
              className="flex items-center justify-between border-b px-3 py-1.5 font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="truncate">{activeArtifact?.filename ?? 'untitled.md'}</span>
              <span className="shrink-0">
                {lineCount} lines · {(displayedMarkdown.length / 1024).toFixed(1)} KB
              </span>
            </div>

            <CodeEditor
              value={displayedMarkdown}
              language="markdown"
              aria-label="MDE Markdown source"
              onChange={(e) => {
                if (activeArtifact && !replayStep) {
                  onUpdateArtifactMarkdown(activeArtifact.id, e.target.value)
                }
              }}
              readOnly={!activeArtifact || replayStep !== undefined}
              placeholder="MDE Markdown source..."
              className="min-h-0 flex-1 text-xs leading-relaxed [--editor-padding:1rem]"
            />

            {diagnostics.length > 0 && (
              <div
                className="border-t p-3 space-y-1.5"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="text-[11px] font-semibold text-amber-600">
                  MDE Diagnostics ({diagnostics.length})
                </div>
                {diagnostics.map((d, idx) => (
                  <div
                    key={`${d.line}-${idx}`}
                    className="rounded-lg border px-2.5 py-1.5 font-mono text-[11px]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <span className="font-semibold text-amber-600">Line {d.line}</span>{' '}
                    [{d.directive}/{d.code}]: {d.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {effectiveTab === 'log' && (
          <div className="p-3.5 space-y-2 font-mono text-xs">
            {steps.length === 0 ? (
              <div className="py-12 text-center" style={{ color: 'var(--text-muted)' }}>
                No execution logs in this session yet
              </div>
            ) : (
              steps.map((step, i) => (
                <div
                  key={step.id}
                  className="overflow-hidden rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-3 py-1.5"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <span className="font-semibold text-[11px]">
                      #{i + 1} {step.title}
                    </span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] uppercase"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {step.status}
                    </span>
                  </div>
                  <div className="p-2.5 space-y-1">
                    {step.command && (
                      <div className="text-[11px]" style={{ color: 'var(--accent)' }}>
                        <CodePreview inline value={`$ ${step.command}`} language="bash" />
                      </div>
                    )}
                    {step.output && (
                      <CodePreview value={step.output} language={structuredOutputLanguage(step.output)}
                        className="text-[11px] leading-relaxed" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {effectiveTab === 'files' && (
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setReplay(null)
                  const num = artifacts.length + 1
                  onCreateArtifact(
                    `New Document ${num}`,
                    `document-${num}.md`,
                    `# New Document ${num}\n\n::: callout {type=note title="Start Authoring MDE"}\nEdit this Markdown directly in the **Source** tab or ask the agent to expand it.\n:::\n\n- [ ] First task item\n- [ ] Second task item\n`,
                  )
                  onChangeTab('source')
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New .md file</span>
              </button>

              <label
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import .md</span>
                <input
                  type="file"
                  accept=".md,.markdown,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const text = await file.text()
                    setReplay(null)
                    onCreateArtifact(file.name.replace(/\.[^.]+$/, ''), file.name, text)
                    onChangeTab('preview')
                    e.target.value = ''
                  }}
                />
              </label>
            </div>

            {artifacts.length === 0 ? (
              <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                No generated files in this session yet
              </div>
            ) : (
              artifacts.map((art) => {
                const isArtEmail = art.category === 'email'
                const isArtActive = art.id === activeArtifact?.id
                const isEditingArt = editingArtId === art.id
                return (
                  <div
                    key={art.id}
                    className="rounded-xl border p-3.5 space-y-2.5 transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: isArtActive ? 'var(--accent)' : 'var(--border-hairline)',
                    }}
                  >
                    {isEditingArt ? (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={editArtTitle}
                            onChange={(e) => setEditArtTitle(e.target.value)}
                            placeholder="Document title"
                            className="rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          />
                          <input
                            type="text"
                            value={editArtFile}
                            onChange={(e) => setEditArtFile(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && onRenameArtifact) {
                                onRenameArtifact(art.id, editArtTitle, editArtFile)
                                setEditingArtId(null)
                              }
                              if (e.key === 'Escape') setEditingArtId(null)
                            }}
                            placeholder="filename.md"
                            className="rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingArtId(null)}
                            className="rounded-lg border px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onRenameArtifact?.(art.id, editArtTitle, editArtFile)
                              setEditingArtId(null)
                            }}
                            className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold">{art.title}</span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                              style={{
                                backgroundColor: 'var(--bg-hover)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {art.category}
                            </span>
                            {isArtActive && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  color: 'var(--accent-ink)',
                                }}
                              >
                                Active
                              </span>
                            )}
                          </div>
                          <div
                            className="mt-0.5 font-mono text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {art.filename} · {((art.image ? imageByteSize(art.image) : art.markdown.length) / 1024).toFixed(1)} KB ·{' '}
                            {new Date(art.updatedAt).toLocaleTimeString('en-US', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {!art.image && (
                            <button
                              type="button"
                              title="Share preview link"
                              onClick={() => void handleShareArtifact(art, art.markdown, 'Live')}
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {onRenameArtifact && (
                            <button
                              type="button"
                              title="Rename file"
                              onClick={() => {
                                setEditingArtId(art.id)
                                setEditArtTitle(art.title)
                                setEditArtFile(art.filename)
                              }}
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {onDuplicateArtifact && !art.image && (
                            <button
                              type="button"
                              title="Duplicate / Fork file"
                              onClick={() => {
                                setReplay(null)
                                onDuplicateArtifact(art.id)
                              }}
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {onDeleteArtifact && (
                            <button
                              type="button"
                              title="Delete file"
                              onClick={() => {
                                if (replay?.artifactId === art.id) setReplay(null)
                                onDeleteArtifact(art.id)
                              }}
                              className="rounded-lg p-1.5 hover:bg-red-500/10 hover:text-red-500"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReplay(null)
                              onSelectArtifact(art.id)
                              onChangeTab(isArtEmail ? 'email' : 'preview')
                            }}
                            className="rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            Open
                          </button>
                        </div>
                      </div>
                    )}

                    {art.image ? (
                      <a
                        href={imageDataUrl(art.image)}
                        download={art.filename}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                      >
                        <Download className="h-3.5 w-3.5" /> Download image
                      </a>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleExportMd(art)}
                          className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <FileText className="h-3 w-3" />
                          .md
                        </button>
                        {isArtEmail ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleExportMjml(art)}
                              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[var(--accent)]"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-hairline)',
                              }}
                            >
                              <Mail className="h-3 w-3" />
                              .mjml
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportEmailHtml(art)}
                              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                              style={{ backgroundColor: 'var(--accent)' }}
                            >
                              <Download className="h-3 w-3" />
                              Email .html
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleExportHtml(art)}
                            disabled={exportingHtml}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            <Download className="h-3 w-3" />
                            {exportingHtml ? 'Preparing HTML…' : 'Standalone .html'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>

      {/* Scalable Bottom Version Replay Bar + History Popover */}
      {steps.length > 0 && (() => {
        // Collect only cleanly rendered (valid) document versions
        const versions: Array<{
          version: number
          stepIdx: number
          step: AgentStep
          artifact: Artifact
        }> = []
        const prevByArtifact = new Map<string, string>()

        steps.forEach((s, idx) => {
          if (s.snapshotMarkdown === undefined) return
          if (s.status !== 'done') return
          const art = s.artifactId
            ? artifacts.find((item) => item.id === s.artifactId)
            : activeArtifact
          if (!art) return
          if (replayScope === 'file' && activeArtifact && art.id !== activeArtifact.id) return
          if (validateMde(s.snapshotMarkdown).length > 0) return
          if (prevByArtifact.get(art.id) === s.snapshotMarkdown) return
          prevByArtifact.set(art.id, s.snapshotMarkdown)
          versions.push({
            version: versions.length + 1,
            stepIdx: idx,
            step: s,
            artifact: art,
          })
        })

        const currentVerIdx = replayStep
          ? versions.findIndex((v) => v.step.id === replayStep.id)
          : versions.length - 1

        const openVersion = (v: (typeof versions)[number], isLatest: boolean) => {
          onSelectArtifact(v.artifact.id)
          if (effectiveTab === 'log' || effectiveTab === 'files') {
            onChangeTab(v.artifact.category === 'email' ? 'email' : 'preview')
          }
          if (isLatest && v.artifact.id === activeArtifact?.id && v.step.snapshotMarkdown === v.artifact.markdown) {
            setReplay(null)
          } else {
            setReplay({ artifactId: v.artifact.id, stepId: v.step.id })
          }
          setHistoryOpen(false)
        }

        const goPrev = () => {
          if (versions.length === 0) return
          const nextIdx = currentVerIdx > 0 ? currentVerIdx - 1 : 0
          openVersion(versions[nextIdx], false)
        }

        const goNext = () => {
          if (versions.length === 0) return
          if (currentVerIdx >= versions.length - 1) {
            setReplay(null)
            return
          }
          const nextIdx = currentVerIdx + 1
          openVersion(versions[nextIdx], nextIdx === versions.length - 1)
        }

        return (
          <div
            className="no-print relative flex h-9 shrink-0 items-center gap-2 border-t px-2.5"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {/* Version History Popover */}
            {historyOpen && (
              <div
                className="absolute right-2.5 bottom-10 z-40 w-80 max-w-[calc(100%-1.25rem)] overflow-hidden rounded-xl border shadow-xl"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div
                  className="flex items-center justify-between border-b px-3 py-2 text-[11px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>Version History ({versions.length})</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {artifacts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setReplayScope((s) => (s === 'file' ? 'all' : 'file'))}
                        className="rounded-md border px-1.5 py-0.5 text-[10px] font-medium hover:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {replayScope === 'file' ? 'This file' : 'All files'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHistoryOpen(false)}
                      className="rounded p-0.5 hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto p-1.5 space-y-1">
                  {versions.length === 0 ? (
                    <div className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No saved document versions yet
                    </div>
                  ) : (
                    [...versions].reverse().map((v, revIdx) => {
                      const isLatest = revIdx === 0
                      const isSelected =
                        (replayStep && replayStep.id === v.step.id) || (!replayStep && isLatest)
                      return (
                        <div
                          key={v.step.id}
                          className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors"
                          style={{
                            backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => openVersion(v, isLatest)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                                style={{
                                  backgroundColor: isSelected ? 'var(--accent)' : 'var(--bg-subtle)',
                                  color: isSelected ? '#ffffff' : 'var(--text-primary)',
                                }}
                              >
                                v{v.version}
                              </span>
                              <span className="truncate font-medium">{v.step.title}</span>
                              {isLatest && (
                                <span className="text-[10px] font-semibold" style={{ color: 'var(--accent)' }}>
                                  Latest
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                              {replayScope === 'all' ? `${v.artifact.filename} · ` : ''}
                              {((v.step.snapshotMarkdown?.length ?? 0) / 1024).toFixed(1)} KB ·{' '}
                              {new Date(v.step.finishedAt ?? v.step.startedAt).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </button>
                          {!v.artifact.image && v.step.snapshotMarkdown && (
                            <div className="flex shrink-0 items-center gap-0.5">
                              {!isLatest && (
                                <button
                                  type="button"
                                  title={`Restore v${v.version} as latest`}
                                  onClick={() => {
                                    const targetId = activeArtifact?.id ?? v.artifact.id
                                    if (onRestoreArtifactVersion) {
                                      onRestoreArtifactVersion(targetId, v.step.snapshotMarkdown!, `v${v.version}`)
                                    } else {
                                      onUpdateArtifactMarkdown(targetId, v.step.snapshotMarkdown!)
                                    }
                                    setReplay(null)
                                    setHistoryOpen(false)
                                    setExportNotice(`Restored v${v.version} as the latest Live version.`)
                                  }}
                                  className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                                  style={{ color: 'var(--accent)' }}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                title={`Share v${v.version}`}
                                onClick={() => {
                                  void handleShareArtifact(v.artifact, v.step.snapshotMarkdown!, `v${v.version}`)
                                  setHistoryOpen(false)
                                }}
                                className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Share2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            )}

            {/* Left: Prev / Next controls */}
            {versions.length > 0 ? (
              <>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={goPrev}
                    disabled={currentVerIdx <= 0}
                    title="Previous version"
                    className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-30"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    disabled={!replayStep}
                    title="Next version"
                    className="rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-30"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Middle: Horizontally scrollable version chips (never squished even with 50+ versions) */}
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5">
                  {versions.map((v, idx) => {
                    const isLatest = idx === versions.length - 1
                    const selected =
                      (replayStep && replayStep.id === v.step.id) || (!replayStep && isLatest)
                    return (
                      <button
                        key={v.step.id}
                        type="button"
                        onClick={() => openVersion(v, isLatest)}
                        title={`v${v.version} · ${v.artifact.filename} · ${v.step.title}`}
                        className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition-all"
                        style={{
                          backgroundColor: selected
                            ? 'var(--accent)'
                            : 'color-mix(in srgb, var(--accent) 14%, var(--bg-surface))',
                          color: selected ? '#ffffff' : 'var(--accent-ink)',
                          border: selected
                            ? '1px solid var(--accent)'
                            : '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
                        }}
                      >
                        v{v.version}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : (
              <span className="flex-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {isRunning ? `Running (${steps.length} steps)…` : `${steps.length} execution step(s)`}
              </span>
            )}

            {/* Right: History Popover Trigger + Live status */}
            <div className="flex shrink-0 items-center gap-1">
              {replayStep && (
                <button
                  type="button"
                  onClick={() => setReplay(null)}
                  className="rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Live
                </button>
              )}
              <button
                type="button"
                onClick={() => setHistoryOpen((o) => !o)}
                title="Open version history"
                className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium hover:border-[var(--accent)]"
                style={{
                  backgroundColor: historyOpen ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: historyOpen ? 'var(--accent)' : 'var(--border-hairline)',
                  color: historyOpen ? 'var(--accent-ink)' : 'var(--text-secondary)',
                }}
              >
                <History className="h-3 w-3" />
                <span>
                  {replayStep
                    ? `v${currentVerIdx + 1}/${versions.length}`
                    : versions.length > 0
                      ? `v${versions.length} · Live`
                      : 'History'}
                </span>
              </button>
            </div>
          </div>
        )
      })()}
    </section>
  )
}
