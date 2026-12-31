import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  BarChart3,
  Check,
  Copy,
  FileCode2,
  Layers,
  Mail,
  PanelLeftOpen,
  PanelRightOpen,
  Paperclip,
  Plug,
  Presentation,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react'
import type {
  AgentMode,
  AgentSettings,
  AgentStep,
  Artifact,
  AttachedFile,
  ChatMessage,
  McpServerConfig,
  MdeTheme,
  TaskSession,
} from './types'
import { restoreSessions } from './lib/sessions'
import { STARTER_TASKS } from './lib/scenarios'
import { runAgentTask } from './lib/agentEngine'
import { downloadFile } from './lib/mde'
import {
  getActiveMcpTools,
  loadMcpServers,
  saveMcpServers,
} from './lib/mcpRegistry'
import { Sidebar } from './components/Sidebar'
import { AgentTimeline } from './components/AgentTimeline'
import { MdeRenderer } from './components/MdeRenderer'
import { WorkspacePanel, type WorkspaceTab } from './components/WorkspacePanel'
import { SettingsModal } from './components/SettingsModal'
import { McpModal } from './components/McpModal'

const SESSIONS_STORAGE_KEY = 'mde-agent-sessions-v1'
const SETTINGS_STORAGE_KEY = 'mde-agent-settings-v1'

const DEFAULT_SETTINGS: AgentSettings = {
  provider: 'builtin',
  apiKey: '',
  baseUrl: 'http://localhost:11434/v1',
  model: '',
  systemPrompt: '',
  theme: 'light',
  allowDemos: true,
  showDiagnostics: true,
}

const MODE_OPTIONS: Array<{ id: AgentMode; label: string }> = [
  { id: 'auto', label: 'Auto Agent' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'presentation', label: 'Slides' },
  { id: 'research', label: 'Architecture & Docs' },
  { id: 'demo', label: 'Interactive Demo' },
  { id: 'email', label: 'Email (MJML)' },
]

function loadSessions(): TaskSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY)
    if (!raw) return []
    return restoreSessions(JSON.parse(raw))
  } catch {
    return []
  }
}

function loadSettings(): AgentSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw), apiKey: '' } : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

const STARTER_ICONS = {
  'bar-chart': BarChart3,
  presentation: Presentation,
  layers: Layers,
  sparkles: Sparkles,
  mail: Mail,
}

export default function App() {
  const [sessions, setSessions] = useState<TaskSession[]>(loadSessions)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [settings, setSettings] = useState<AgentSettings>(loadSettings)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [workspaceMaximized, setWorkspaceMaximized] = useState(false)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview')
  const [workspaceWidthPct, setWorkspaceWidthPct] = useState(52)
  const [isResizing, setIsResizing] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [mcpOpen, setMcpOpen] = useState(false)
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(loadMcpServers)
  const [saveFailed, setSaveFailed] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<AgentMode>('auto')
  const [attachments, setAttachments] = useState<AttachedFile[]>([])
  const [isDraggingFile, setIsDraggingFile] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const attachInputRef = useRef<HTMLInputElement | null>(null)

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null
  const isRunning = activeSession?.status === 'running'

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-app-theme', settings.theme)
  }, [settings.theme])

  // Persist sessions & settings
  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions))
      setSaveFailed(false)
    } catch {
      setSaveFailed(true)
    }
  }, [sessions])

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...settings, apiKey: undefined }))
    } catch {
      // ignore quota errors
    }
  }, [settings])

  useEffect(() => {
    saveMcpServers(mcpServers)
  }, [mcpServers])

  // Auto-scroll chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [activeSession?.messages.length, activeSession?.status])

  // Keyboard shortcuts: Cmd/Ctrl+K (New Task), Cmd/Ctrl+. (Toggle Workspace)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        handleNewTask()
      } else if ((e.metaKey || e.ctrlKey) && e.key === '.') {
        e.preventDefault()
        setWorkspaceOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Drag resize for split workspace
  useEffect(() => {
    if (!isResizing) return
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current
      if (!container) return
      const rect = container.getBoundingClientRect()
      const rightWidth = rect.right - e.clientX
      const pct = Math.min(72, Math.max(32, (rightWidth / rect.width) * 100))
      setWorkspaceWidthPct(pct)
    }
    const onUp = () => setIsResizing(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [isResizing])

  const updateSession = (
    sessionId: string,
    updater: (prev: TaskSession) => TaskSession,
  ) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? updater(s) : s)),
    )
  }

  const handleStop = () => {
    abortRef.current?.abort()
    abortRef.current = null
  }

  const handleAttachFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const next: AttachedFile[] = []
    for (const file of Array.from(fileList).slice(0, 4)) {
      if (file.size > 2 * 1024 * 1024) continue
      const content = await file.text()
      next.push({
        id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        size: file.size,
        type: file.type || 'text/plain',
        content,
      })
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, 4))
    }
  }

  const handleSubmit = async (customPrompt?: string, customMode?: AgentMode) => {
    const activeAttachments = customPrompt ? [] : attachments
    const text =
      (customPrompt ?? prompt).trim() ||
      (activeAttachments.length > 0
        ? `Analyze attached file(s): ${activeAttachments.map((f) => f.name).join(', ')}`
        : '')
    if (!text || isRunning) return

    const selectedMode = customMode ?? mode
    setPrompt('')
    if (!customPrompt) setAttachments([])

    let sessionId = activeSessionId
    const now = Date.now()
    const userMsg: ChatMessage = {
      id: `msg-u-${now}`,
      role: 'user',
      content: text,
      createdAt: now,
      mode: selectedMode,
      attachments:
        activeAttachments.length > 0
          ? activeAttachments.map(({ id, name, size }) => ({ id, name, size }))
          : undefined,
    }
    const assistantMsgId = `msg-a-${now + 1}`
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: now + 1,
      plan: [],
      steps: [],
      artifactIds: [],
      isStreaming: true,
    }

    if (!sessionId || !sessions.some((s) => s.id === sessionId)) {
      sessionId = `task-${now.toString(36)}`
      const newSession: TaskSession = {
        id: sessionId,
        title: text.slice(0, 64),
        mode: selectedMode,
        status: 'running',
        createdAt: now,
        updatedAt: now,
        messages: [userMsg, assistantMsg],
        artifacts: [],
        activeArtifactId: null,
      }
      setSessions((prev) => [newSession, ...prev])
      setActiveSessionId(sessionId)
    } else {
      updateSession(sessionId, (s) => ({
        ...s,
        status: 'running',
        updatedAt: now,
        messages: [...s.messages, userMsg, assistantMsg],
      }))
    }

    setWorkspaceOpen(true)
    setWorkspaceTab(selectedMode === 'email' ? 'email' : 'preview')

    const controller = new AbortController()
    abortRef.current = controller
    const targetSessionId = sessionId
    const currentActiveArtifact = activeSession
      ? activeSession.artifacts.find((a) => a.id === activeSession.activeArtifactId) ??
        activeSession.artifacts[activeSession.artifacts.length - 1] ??
        null
      : null
    const priorHistory = activeSession ? activeSession.messages : []

    try {
      await runAgentTask(
        text,
        selectedMode,
        settings,
        {
          onPlanUpdate: (plan) => {
            updateSession(targetSessionId, (s) => ({
              ...s,
              updatedAt: Date.now(),
              messages: s.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, plan } : m,
              ),
            }))
          },
          onStepUpdate: (steps) => {
            updateSession(targetSessionId, (s) => ({
              ...s,
              updatedAt: Date.now(),
              messages: s.messages.map((m) =>
                m.id === assistantMsgId ? { ...m, steps } : m,
              ),
            }))
          },
          onArtifactUpdate: (artifact: Artifact) => {
            if (artifact.category === 'email') {
              setWorkspaceTab('email')
            }
            updateSession(targetSessionId, (s) => {
              const exists = s.artifacts.some((a) => a.id === artifact.id)
              const artifacts = exists
                ? s.artifacts.map((a) => (a.id === artifact.id ? artifact : a))
                : [...s.artifacts, artifact]
              return {
                ...s,
                updatedAt: Date.now(),
                artifacts,
                activeArtifactId: artifact.id,
                messages: s.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        artifactIds: m.artifactIds?.includes(artifact.id)
                          ? m.artifactIds
                          : [...(m.artifactIds ?? []), artifact.id],
                      }
                    : m,
                ),
              }
            })
          },
          onSummaryUpdate: (content, streaming) => {
            updateSession(targetSessionId, (s) => ({
              ...s,
              updatedAt: Date.now(),
              messages: s.messages.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, content, isStreaming: streaming }
                  : m,
              ),
            }))
          },
        },
        controller.signal,
        {
          currentArtifact: currentActiveArtifact,
          history: priorHistory,
          attachments: activeAttachments,
          mcpServers,
          sessions,
        },
      )

      updateSession(targetSessionId, (s) => ({
        ...s,
        status: 'completed',
        updatedAt: Date.now(),
        messages: s.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, isStreaming: false } : m,
        ),
      }))
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError'
      const errorText = isAbort
        ? '*Agent execution stopped by user.*'
        : `::: callout {type=warning title="Execution Error"}\n${err instanceof Error ? err.message : 'Unknown error'}\n:::`

      updateSession(targetSessionId, (s) => ({
        ...s,
        status: isAbort ? 'idle' : 'error',
        updatedAt: Date.now(),
        messages: s.messages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                steps: m.steps?.map(step => step.status === 'running'
                  ? { ...step, status: 'error', finishedAt: Date.now() }
                  : step),
                content: m.content ? `${m.content}\n\n${errorText}` : errorText,
                isStreaming: false,
              }
            : m,
        ),
      }))
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  const handleNewTask = () => {
    handleStop()
    setAttachments([])
    setActiveSessionId(null)
    setWorkspaceOpen(false)
    setWorkspaceMaximized(false)
    setPrompt('')
  }

  const handleSelectSession = (id: string) => {
    if (id !== activeSessionId) {
      handleStop()
      setPrompt('')
      setAttachments([])
    }
    setActiveSessionId(id)
    const found = sessions.find((s) => s.id === id)
    if (found && found.artifacts.length > 0) {
      const currentArt =
        found.artifacts.find((a) => a.id === found.activeArtifactId) ??
        found.artifacts[found.artifacts.length - 1]
      setWorkspaceTab(currentArt?.category === 'email' ? 'email' : 'preview')
      setWorkspaceOpen(true)
    } else {
      setWorkspaceOpen(false)
    }
  }

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id))
    if (activeSessionId === id) {
      handleStop()
      setAttachments([])
      setActiveSessionId(null)
      setWorkspaceOpen(false)
    }
  }

  const handleRenameSession = (id: string, title: string) => {
    updateSession(id, (s) => ({ ...s, title, updatedAt: Date.now() }))
  }

  const handleTogglePinSession = (id: string) => {
    updateSession(id, (s) => ({ ...s, pinned: !s.pinned }))
  }

  const handleCreateArtifact = (title: string, filename: string, markdown: string) => {
    if (!activeSession) return
    const id = `art-${Date.now().toString(36)}`
    const category: Artifact['category'] = /email|mjml/i.test(filename) ? 'email' : 'report'
    const newArt: Artifact = {
      id,
      title,
      filename,
      category,
      markdown,
      updatedAt: Date.now(),
    }
    updateSession(activeSession.id, (s) => ({
      ...s,
      updatedAt: Date.now(),
      artifacts: [...s.artifacts, newArt],
      activeArtifactId: id,
    }))
  }

  const handleExportBackup = () => {
    downloadFile(
      JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), sessions }, null, 2),
      `mde-agent-backup-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json;charset=utf-8',
    )
  }

  const handleImportBackup = (jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as { sessions?: TaskSession[] } | TaskSession[]
      const imported = Array.isArray(parsed) ? parsed : parsed.sessions
      const valid = restoreSessions(imported)
      if (!valid.length) throw new Error('No valid sessions')
      setSessions((prev) => {
        const existingIds = new Set(prev.map((s) => s.id))
        const merged = [...valid.filter((s) => s && s.id && !existingIds.has(s.id)), ...prev]
        return merged
      })
    } catch {
      window.alert('No valid sessions found in this backup.')
    }
  }

  const handleClearAllSessions = () => {
    handleStop()
    setSessions([])
    setAttachments([])
    setActiveSessionId(null)
    setWorkspaceOpen(false)
  }

  const handleRegenerateLast = () => {
    if (!activeSession || isRunning) return
    const lastUser = [...activeSession.messages].reverse().find((m) => m.role === 'user')
    if (!lastUser) return
    handleSubmit(lastUser.content, lastUser.mode ?? activeSession.mode)
  }

  const handleInspectStep = (step: AgentStep) => {
    if (step.artifactId && activeSession) {
      updateSession(activeSession.id, (s) => ({
        ...s,
        activeArtifactId: step.artifactId!,
      }))
      setWorkspaceTab(step.snapshotMarkdown ? 'preview' : 'log')
    } else {
      setWorkspaceTab('log')
    }
    setWorkspaceOpen(true)
  }

  const handleUpdateArtifactMarkdown = (artifactId: string, markdown: string) => {
    if (!activeSession) return
    updateSession(activeSession.id, (s) => ({
      ...s,
      updatedAt: Date.now(),
      artifacts: s.artifacts.map((a) =>
        a.id === artifactId ? { ...a, markdown, updatedAt: Date.now() } : a,
      ),
    }))
  }

  const allSessionSteps: AgentStep[] =
    activeSession?.messages.flatMap((m) => m.steps ?? []) ?? []
  const activeMcpToolCount = getActiveMcpTools(mcpServers).length
  const activeArtifactForModal = activeSession
    ? activeSession.artifacts.find((a) => a.id === activeSession.activeArtifactId) ??
      activeSession.artifacts[activeSession.artifacts.length - 1] ??
      null
    : null

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {saveFailed && (
        <div role="alert" className="fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded bg-red-800 p-3 text-sm text-white">
          Browser storage unavailable or full. Export a backup before closing this tab.
        </div>
      )}
      {/* Left Sidebar */}
      <div className="no-print h-full">
        <Sidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          settings={settings}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onNewTask={handleNewTask}
          onSelectSession={handleSelectSession}
          onDeleteSession={handleDeleteSession}
          onRenameSession={handleRenameSession}
          onTogglePinSession={handleTogglePinSession}
          onChangeTheme={(theme: MdeTheme) => setSettings((s) => ({ ...s, theme }))}
          onOpenMcp={() => setMcpOpen(true)}
          mcpToolCount={activeMcpToolCount}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </div>

      {/* Hidden Shared File Attachment Input */}
      <input
        ref={attachInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.txt,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,.yml,.yaml"
        className="hidden"
        onChange={(e) => {
          handleAttachFiles(e.target.files)
          e.target.value = ''
        }}
      />

      {/* Main Content + Live Workspace Split */}
      <div
        ref={splitContainerRef}
        className={`relative flex min-w-0 flex-1 overflow-hidden ${isResizing ? 'select-none' : ''}`}
      >
        {/* Chat Column (supports Drag-and-Drop file upload) */}
        {!workspaceMaximized && (
          <main
            onDragOver={(e) => {
              e.preventDefault()
              if (e.dataTransfer.types.includes('Files')) setIsDraggingFile(true)
            }}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setIsDraggingFile(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setIsDraggingFile(false)
              handleAttachFiles(e.dataTransfer.files)
            }}
            className="no-print relative flex min-w-0 flex-1 flex-col overflow-hidden"
          >
            {isDraggingFile && (
              <div className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed bg-[var(--accent-soft)]/80 backdrop-blur-xs" style={{ borderColor: 'var(--accent)' }}>
                <div className="text-center">
                  <Paperclip className="mx-auto mb-2 h-7 w-7" style={{ color: 'var(--accent)' }} />
                  <div className="text-sm font-semibold" style={{ color: 'var(--accent-ink)' }}>
                    Drop files here to attach (.csv, .md, .json, code)
                  </div>
                </div>
              </div>
            )}
            {/* Top Header */}
            <header
              className="flex h-13 shrink-0 items-center justify-between border-b px-4"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex min-w-0 items-center gap-2">
                {!sidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    title="Open sidebar"
                    className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                  </button>
                )}
                <h1 className="truncate text-sm font-semibold">
                  {activeSession ? activeSession.title : 'MDE Agent Workspace'}
                </h1>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMcpOpen(true)}
                  title="Manage MCP Servers & Agent Memory"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Plug className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  <span>MCP</span>
                  <span
                    className="rounded-full px-1.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-ink)',
                    }}
                  >
                    {activeMcpToolCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title="Model & Agent Settings"
                  className="hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)] sm:inline-flex"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Settings className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden xl:inline">
                    {settings.provider === 'builtin'
                      ? 'Auto Engine'
                      : settings.model || settings.provider}
                  </span>
                </button>

                {activeSession && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:border-[var(--accent)]"
                    style={{
                      backgroundColor: workspaceOpen
                        ? 'var(--accent-soft)'
                        : 'var(--bg-surface)',
                      borderColor: workspaceOpen
                        ? 'var(--accent)'
                        : 'var(--border-hairline)',
                      color: workspaceOpen
                        ? 'var(--accent-ink)'
                        : 'var(--text-secondary)',
                    }}
                  >
                    <PanelRightOpen className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">Workspace</span>
                    {activeSession.artifacts.length > 0 && (
                      <span className="font-mono text-[10px]">
                        ({activeSession.artifacts.length})
                      </span>
                    )}
                  </button>
                )}
              </div>
            </header>

            {/* Welcome View OR Conversation Thread */}
            {!activeSession ? (
              <div className="flex-1 overflow-y-auto px-4 py-10 sm:px-8">
                <div className="mx-auto flex max-w-3xl flex-col items-center">
                  <div
                    className="mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Wand2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>Powered by @winai/mde · Interactive Markdown Engine</span>
                  </div>

                  <h2 className="text-center text-2xl font-bold tracking-tight sm:text-4xl">
                    What should the agent build today?
                  </h2>
                  <p
                    className="mt-2.5 max-w-xl text-center text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Plan, invoke MCP tools, and ship interactive deliverables — dashboards, slide
                    decks, architecture specs, runnable sandboxes, and MJML emails in one workspace.
                  </p>

                  {/* Hero Composer */}
                  <div
                    className="mt-7 w-full rounded-2xl border p-3 shadow-sm transition-shadow focus-within:ring-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      // @ts-expect-error css var ring
                      '--tw-ring-color': 'var(--ring-focus)',
                    }}
                  >
                    <textarea
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          handleSubmit()
                        }
                      }}
                      placeholder="Describe a task, drop a CSV/Markdown file, or ask to build a dashboard, slide deck, or email..."
                      className="w-full resize-none bg-transparent px-1.5 py-1 text-sm outline-none placeholder:text-[var(--text-muted)]"
                    />

                    {attachments.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {attachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            <Paperclip className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                            <span className="max-w-[160px] truncate">{att.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                              }
                              className="hover:text-red-500"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => attachInputRef.current?.click()}
                          title="Attach files (.csv, .md, .json, code)"
                          className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors hover:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          <span>Attach</span>
                        </button>
                        {MODE_OPTIONS.map((opt) => {
                          const active = mode === opt.id
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setMode(opt.id)}
                              className="rounded-lg px-2.5 py-1 text-xs font-medium transition-colors"
                              style={{
                                backgroundColor: active
                                  ? 'var(--accent-soft)'
                                  : 'var(--bg-subtle)',
                                color: active
                                  ? 'var(--accent-ink)'
                                  : 'var(--text-secondary)',
                              }}
                            >
                              {opt.label}
                            </button>
                          )
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSubmit()}
                        disabled={!prompt.trim() && attachments.length === 0}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-white transition-all disabled:opacity-35 hover:opacity-90"
                        style={{ backgroundColor: 'var(--accent)' }}
                        title="Send prompt (Enter)"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Starter Task Cards */}
                  <div className="mt-9 w-full">
                    <div
                      className="mb-3 text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Quick-Start Agent Templates
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {STARTER_TASKS.map((task) => {
                        const Icon = STARTER_ICONS[task.icon]
                        return (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => handleSubmit(task.prompt, task.mode)}
                            className="group flex flex-col justify-between rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-sm"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            <div>
                              <div className="flex items-center justify-between">
                                <span
                                  className="flex h-8 w-8 items-center justify-center rounded-xl"
                                  style={{
                                    backgroundColor: 'var(--accent-soft)',
                                    color: 'var(--accent-ink)',
                                  }}
                                >
                                  <Icon className="h-4 w-4" />
                                </span>
                                <span
                                  className="rounded-md px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--bg-subtle)',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {task.badge}
                                </span>
                              </div>
                              <div className="mt-3 text-sm font-semibold leading-snug group-hover:text-[var(--accent)]">
                                {task.title}
                              </div>
                              <p
                                className="mt-1 text-xs leading-relaxed"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {task.subtitle}
                              </p>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Message Thread */}
                <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                  <div className="mx-auto max-w-2xl space-y-6">
                    {activeSession.messages.map((msg) => {
                      if (msg.role === 'user') {
                        return (
                          <div key={msg.id} className="flex justify-end">
                            <div
                              className="max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3 text-sm leading-relaxed shadow-xs"
                              style={{
                                backgroundColor: 'var(--accent)',
                                color: '#ffffff',
                              }}
                            >
                              {msg.content}
                              {msg.attachments && msg.attachments.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {msg.attachments.map((att) => (
                                    <span
                                      key={att.id}
                                      className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11px]"
                                    >
                                      <Paperclip className="h-3 w-3" />
                                      {att.name}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      }

                      const msgArtifacts = (msg.artifactIds ?? [])
                        .map((id) => activeSession.artifacts.find((a) => a.id === id))
                        .filter((a): a is Artifact => Boolean(a))

                      return (
                        <div key={msg.id} className="space-y-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="flex h-6 w-6 items-center justify-center rounded-lg text-white text-[11px] font-bold"
                              style={{ backgroundColor: 'var(--accent)' }}
                            >
                              M
                            </span>
                            <span className="text-xs font-semibold">MDE Agent</span>
                            {msg.isStreaming && (
                              <span
                                className="inline-flex items-center gap-1 text-[11px]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full animate-pulse-dot"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                />
                                Working...
                              </span>
                            )}
                          </div>

                          <AgentTimeline
                            plan={msg.plan}
                            steps={msg.steps}
                            onInspectStep={handleInspectStep}
                          />

                          {msg.content && (
                            <div
                              className="group relative rounded-2xl border px-4 py-3.5"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-hairline)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(msg.content)
                                  setCopiedMsgId(msg.id)
                                  setTimeout(() => setCopiedMsgId(null), 1600)
                                }}
                                title="Copy message"
                                className="absolute top-2.5 right-2.5 rounded-lg p-1.5 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-hover)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {copiedMsgId === msg.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <MdeRenderer
                                source={msg.content}
                                theme={settings.theme}
                                allowDemos={false}
                                anchorPrefix={`chat-${msg.id}-`}
                                variant="chat"
                              />
                            </div>
                          )}

                          {/* Artifact Deliverable Cards */}
                          {msgArtifacts.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {msgArtifacts.map((art) => (
                                <button
                                  key={art.id}
                                  type="button"
                                  onClick={() => {
                                    updateSession(activeSession.id, (s) => ({
                                      ...s,
                                      activeArtifactId: art.id,
                                    }))
                                    setWorkspaceTab(art.category === 'email' ? 'email' : 'preview')
                                    setWorkspaceOpen(true)
                                  }}
                                  className="flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all hover:border-[var(--accent)] hover:shadow-xs"
                                  style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    borderColor: 'var(--border-hairline)',
                                  }}
                                >
                                  <span
                                    className="flex h-8 w-8 items-center justify-center rounded-lg"
                                    style={{
                                      backgroundColor: 'var(--accent-soft)',
                                      color: 'var(--accent-ink)',
                                    }}
                                  >
                                    <FileCode2 className="h-4 w-4" />
                                  </span>
                                  <div>
                                    <div className="text-xs font-semibold">{art.title}</div>
                                    <div
                                      className="font-mono text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {art.filename} · Open in Workspace
                                    </div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                    {/* Smart Follow-up Suggestions + Regenerate */}
                    {!isRunning && activeSession.messages.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {activeSession.artifacts.length > 0 &&
                          [
                            'Add an FAQ section',
                            'Add a comparison table',
                            'Add a performance chart',
                            'Add a verification checklist',
                          ].map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => handleSubmit(suggestion)}
                              className="rounded-full border px-3 py-1 text-[11px] font-medium transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              style={{
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              + {suggestion}
                            </button>
                          ))}
                        <button
                          type="button"
                          onClick={handleRegenerateLast}
                          title="Regenerate last response"
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Regenerate</span>
                        </button>
                      </div>
                    )}
                    <div ref={messagesEndRef} />
                  </div>
                </div>

                {/* Bottom Sticky Composer */}
                <div
                  className="shrink-0 border-t px-4 py-3 sm:px-6"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="mx-auto max-w-2xl space-y-2">
                    {attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {attachments.map((att) => (
                          <span
                            key={att.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            <Paperclip className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                            <span className="max-w-[160px] truncate">{att.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                              }
                              className="hover:text-red-500"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div
                      className="flex items-end gap-2 rounded-2xl border p-2 shadow-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => attachInputRef.current?.click()}
                        title="Attach files (.csv, .md, .json, code)"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Paperclip className="h-4 w-4" />
                      </button>
                      <textarea
                        rows={1}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            handleSubmit()
                          }
                        }}
                        placeholder="Ask a follow-up, drop a CSV/MD file, or refine the active artifact..."
                        className="max-h-36 flex-1 resize-none bg-transparent px-1 py-1.5 text-sm outline-none placeholder:text-[var(--text-muted)]"
                      />
                      {isRunning ? (
                        <button
                          type="button"
                          onClick={handleStop}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500 text-white hover:bg-red-600"
                          title="Stop agent"
                        >
                          <Square className="h-3.5 w-3.5 fill-current" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSubmit()}
                          disabled={!prompt.trim() && attachments.length === 0}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition-opacity disabled:opacity-35 hover:opacity-90"
                          style={{ backgroundColor: 'var(--accent)' }}
                          title="Send prompt"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </main>
        )}

        {/* Desktop Drag Resize Handle */}
        {workspaceOpen && activeSession && !workspaceMaximized && (
          <div
            role="separator"
            aria-orientation="vertical"
            title="Drag to resize Workspace"
            onMouseDown={() => setIsResizing(true)}
            className="hidden md:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center transition-colors hover:bg-[var(--accent)]/30"
          >
            <span
              className="h-10 w-0.5 rounded-full"
              style={{ backgroundColor: 'var(--border-strong)' }}
            />
          </div>
        )}

        {/* Right Live Workspace Panel (Responsive Overlay on Mobile, Resizable Split on Desktop) */}
        {workspaceOpen && activeSession && (
          <div
            className={
              workspaceMaximized
                ? 'h-full w-full'
                : 'fixed inset-0 z-40 h-full w-full md:static md:z-auto md:shrink-0'
            }
            style={
              !workspaceMaximized
                ? { width: undefined, flexBasis: `${workspaceWidthPct}%` }
                : undefined
            }
          >
            <WorkspacePanel
              artifacts={activeSession.artifacts}
              activeArtifactId={activeSession.activeArtifactId}
              steps={allSessionSteps}
              isRunning={isRunning}
              theme={settings.theme}
              allowDemos={settings.allowDemos}
              tab={workspaceTab}
              isMaximized={workspaceMaximized}
              onChangeTab={setWorkspaceTab}
              onSelectArtifact={(id) =>
                updateSession(activeSession.id, (s) => ({
                  ...s,
                  activeArtifactId: id,
                }))
              }
              onUpdateArtifactMarkdown={handleUpdateArtifactMarkdown}
              onCreateArtifact={handleCreateArtifact}
              onToggleMaximize={() => setWorkspaceMaximized((v) => !v)}
              onClose={() => {
                setWorkspaceMaximized(false)
                setWorkspaceOpen(false)
              }}
            />
          </div>
        )}
      </div>

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        sessionCount={sessions.length}
        onClose={() => setSettingsOpen(false)}
        onChange={setSettings}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onClearAllSessions={handleClearAllSessions}
      />

      {/* MCP Hub Modal */}
      <McpModal
        open={mcpOpen}
        servers={mcpServers}
        activeArtifact={activeArtifactForModal}
        sessions={sessions}
        theme={settings.theme}
        onClose={() => setMcpOpen(false)}
        onChangeServers={setMcpServers}
      />
    </div>
  )
}
