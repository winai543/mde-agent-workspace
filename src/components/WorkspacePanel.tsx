import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  Loader2,
  Mail,
  Paperclip,
  Maximize2,
  Minimize2,
  Plus,
  Printer,
  Terminal,
  Upload,
  X,
} from 'lucide-react'
import type { DirectiveDiagnostic } from '@winai/mde'
import type { AgentStep, Artifact, MdeTheme } from '../types'
import { MdeRenderer } from './MdeRenderer'
import { EmailPreview } from './EmailPreview'
import { OptionPicker } from './OptionPicker'
import { imageByteSize, imageDataUrl } from '../lib/images'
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
  onAttachImage: (artifact: Artifact) => void
  onCreateArtifact: (title: string, filename: string, markdown: string) => void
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
  onCreateArtifact,
  onAttachImage,
  onToggleMaximize,
  onClose,
}: WorkspacePanelProps) {
  const [copied, setCopied] = useState(false)
  const [exportingHtml, setExportingHtml] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [replay, setReplay] = useState<{ artifactId: string; stepId: string } | null>(null)

  const activeArtifact =
    artifacts.find((a) => a.id === activeArtifactId) ??
    artifacts[artifacts.length - 1] ??
    null

  const replayIndex = replay && replay.artifactId === activeArtifact?.id
    ? steps.findIndex(step => step.id === replay.stepId && step.snapshotMarkdown !== undefined)
    : -1
  const replayStep = steps[replayIndex]
  const displayedMarkdown = replayStep?.snapshotMarkdown ?? activeArtifact?.markdown ?? ''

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
        {/* Left: Status Indicator + Compact Segmented Tabs */}
        <div className="flex min-w-0 items-center gap-2">
          <span
            title={isRunning ? 'Agent running' : activeArtifact?.filename ?? 'MDE Studio'}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-ink)',
            }}
          >
            {isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            )}
          </span>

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

        {/* Right: Artifact Switcher (if multiple) + Validation Pill + Quick Actions */}
        <div className="flex shrink-0 items-center gap-1">
          {artifacts.length > 1 && (
            <div className="hidden max-w-36 xl:block">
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
                className="hidden items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-600 dark:text-emerald-400 lg:inline-flex"
              >
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span>Valid</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onChangeTab('source')}
                title="View MDE Validator diagnostics"
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-amber-600"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span>{diagnostics.length}</span>
              </button>
            )
          )}

          {activeArtifact && (
            <>
              <button
                type="button"
                onClick={handleCopySource}
                title="Copy MDE Markdown"
                className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={handlePrint}
                disabled={printing}
                title="Print or Save as PDF"
                aria-label="Print or Save as PDF"
                className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-muted)' }}
              >
                {printing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggleMaximize}
            title={isMaximized ? 'Restore split view' : 'Maximize workspace'}
            className="rounded-md p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            {isMaximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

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

      {replayStep && (
        <div className="no-print flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs">
          <span role="status">
            Replaying step {replayIndex + 1}: <strong>{replayStep.title}</strong>
          </span>
          <button
            type="button"
            onClick={() => setReplay(null)}
            className="shrink-0 font-semibold text-[var(--accent-ink)] underline"
          >
            Back to latest
          </button>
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

            <textarea
              value={displayedMarkdown}
              onChange={(e) => {
                if (activeArtifact && !replayStep) {
                  onUpdateArtifactMarkdown(activeArtifact.id, e.target.value)
                }
              }}
              readOnly={!activeArtifact || replayStep !== undefined}
              spellCheck={false}
              placeholder="MDE Markdown source..."
              className="w-full flex-1 resize-none bg-transparent p-4 font-mono text-xs leading-relaxed outline-none"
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
                        $ {step.command}
                      </div>
                    )}
                    {step.output && (
                      <pre
                        className="whitespace-pre-wrap text-[11px] leading-relaxed"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {step.output}
                      </pre>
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
                return (
                  <div
                    key={art.id}
                    className="rounded-xl border p-3.5 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{art.title}</div>
                        <div
                          className="mt-0.5 font-mono text-[11px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {art.filename} · {((art.image ? imageByteSize(art.image) : art.markdown.length) / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setReplay(null)
                          onSelectArtifact(art.id)
                          onChangeTab(isArtEmail ? 'email' : 'preview')
                        }}
                        className="shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        Open
                      </button>
                    </div>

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

      {/* Slim Bottom Step Replay Bar */}
      {steps.length > 0 && (
        <div
          className="no-print flex h-8 shrink-0 items-center gap-2.5 border-t px-3"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Replay
          </span>
          <div className="flex flex-1 items-center gap-1">
            {steps.map((s, idx) => {
              const selected =
                replayIndex === idx || (!replayStep && idx === steps.length - 1)
              return (
                <button
                  key={s.id}
                  type="button"
                  title={`${idx + 1}. ${s.title}`}
                  onClick={() => {
                    if (idx === steps.length - 1) {
                      setReplay(null)
                      return
                    }
                    const artifact = s.artifactId
                      ? artifacts.find(item => item.id === s.artifactId)
                      : activeArtifact
                    if (s.snapshotMarkdown === undefined || !artifact) {
                      onChangeTab('log')
                      return
                    }
                    onSelectArtifact(artifact.id)
                    setReplay({ artifactId: artifact.id, stepId: s.id })
                  }}
                  className="h-1.5 flex-1 rounded-full transition-all"
                  style={{
                    backgroundColor: selected
                      ? 'var(--accent)'
                      : s.status === 'done'
                        ? 'var(--border-strong)'
                        : 'var(--border-hairline)',
                  }}
                />
              )
            })}
          </div>
          <span className="shrink-0 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {replayStep !== undefined ? `${replayIndex + 1}/${steps.length}` : 'Live'}
          </span>
        </div>
      )}
    </section>
  )
}
