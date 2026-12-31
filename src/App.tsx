import { useEffect, useRef, useState } from 'react'
import {
  BarChart3,
  Check,
  Copy,
  FileCode2,
  ImageIcon,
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
import { openSessionStore, readStoredSessions, restoreSessions, writeStoredSessions } from './lib/sessions'
import { imageByteSize, imageDataUrl, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, readRasterFile } from './lib/images'
import { STARTER_TASKS } from './lib/scenarios'
import { runAgentTask } from './lib/agentEngine'
import { getLlmModel } from './lib/llmSettings'
import { getRoleModel, getWorkflow, suggestLlmFollowups } from './lib/llmWorkflow'
import { formatCachedTokens } from './lib/llmClient'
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
import { TaskComposer } from './components/TaskComposer'
import { UsageModal } from './components/UsageModal'

const SESSIONS_STORAGE_KEY = 'mde-agent-sessions-v1'
const SETTINGS_STORAGE_KEY = 'mde-agent-settings-v1'
const defaultFollowups = [
  'Add an FAQ section', 'Add a comparison table', 'Add a performance chart', 'Add a verification checklist',
]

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
  const [sessions, setSessions] = useState<TaskSession[]>([])
  const [sessionStore, setSessionStore] = useState<{ db: IDBDatabase | null } | null>(null)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [settings, setSettings] = useState<AgentSettings>(loadSettings)
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [workspaceMaximized, setWorkspaceMaximized] = useState(false)
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview')
  const [workspaceWidthPct, setWorkspaceWidthPct] = useState(52)
  const [isResizing, setIsResizing] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [mcpOpen, setMcpOpen] = useState(false)
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(loadMcpServers)
  const [saveFailed, setSaveFailed] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<AgentMode>('auto')
  const [{ attachments, attachmentNotice }, setAttachmentState] = useState<{
    attachments: AttachedFile[]
    attachmentNotice: string
  }>({ attachments: [], attachmentNotice: '' })
  const [isDraggingFile, setIsDraggingFile] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const attachInputRef = useRef<HTMLInputElement | null>(null)
  const attachmentGeneration = useRef(0)

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null
  const isRunning = activeSession?.status === 'running'

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-app-theme', settings.theme)
  }, [settings.theme])

  useEffect(() => {
    let cancelled = false
    let db: IDBDatabase | null = null
    const load = async () => {
      try {
        db = await openSessionStore()
        if (cancelled) {
          db.close()
          return
        }
        const stored = await readStoredSessions(db)
        if (cancelled) return
        setSessions(stored === undefined ? loadSessions() : restoreSessions(stored))
        setSessionStore({ db })
      } catch {
        db?.close()
        if (!cancelled) {
          setSessions(loadSessions())
          setSessionStore({ db: null })
        }
      }
    }
    void load()
    return () => {
      cancelled = true
      db?.close()
    }
  }, [])

  useEffect(() => {
    if (!sessionStore) return
    const { db } = sessionStore
    let superseded = false
    const save = async () => {
      try {
        if (db) {
          await writeStoredSessions(db, sessions)
          try {
            localStorage.removeItem(SESSIONS_STORAGE_KEY)
          } catch {
            // IndexedDB already holds the sessions.
          }
        } else {
          localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions))
        }
        if (!superseded) setSaveFailed(false)
      } catch {
        if (!superseded) setSaveFailed(true)
      }
    }
    const timer = sessions.some(session => session.status === 'running') ? setTimeout(save, 250) : undefined
    if (timer === undefined) void save()
    return () => {
      superseded = true
      clearTimeout(timer)
    }
  }, [sessions, sessionStore])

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
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return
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

  const clearAttachments = () => {
    attachmentGeneration.current += 1
    setAttachmentState({ attachments: [], attachmentNotice: '' })
  }

  const removeAttachment = (id: string) => {
    setAttachmentState(current => ({
      attachments: current.attachments.filter(file => file.id !== id),
      attachmentNotice: '',
    }))
  }

  const handleAttachFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList ?? [])
    if (files.length === 0) return

    const generation = attachmentGeneration.current
    const added: AttachedFile[] = []
    const oversized: string[] = []
    const unreadable: string[] = []
    const unsupportedImages: string[] = []
    let overLimit = 0

    for (const file of files) {
      if (attachmentGeneration.current !== generation) return
      if (file.size > MAX_ATTACHMENT_BYTES) {
        oversized.push(file.name)
        continue
      }
      if (added.length >= MAX_ATTACHMENTS) {
        overLimit += 1
        continue
      }
      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|heic|heif|tiff?|avif)$/i.test(file.name)
      try {
        const image = isImage ? await readRasterFile(file) : undefined
        added.push({
          id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
          name: file.name,
          size: file.size,
          type: image?.mimeType ?? (file.type || 'text/plain'),
          content: isImage ? '' : await file.text(),
          ...(image ? { image } : {}),
        })
      } catch {
        if (isImage) unsupportedImages.push(file.name)
        else unreadable.push(file.name)
      }
    }

    if (attachmentGeneration.current !== generation) return
    setAttachmentState(current => {
      const available = MAX_ATTACHMENTS - current.attachments.length
      const skipped = overLimit + Math.max(0, added.length - available)
      const messages: string[] = []
      if (oversized.length) messages.push(`Over the 2 MB per-file limit: ${oversized.join(', ')}.`)
      if (unsupportedImages.length) messages.push(`Use a valid PNG, JPEG, or WebP image for ${unsupportedImages.join(', ')}.`)
      if (unreadable.length) messages.push(`Could not read: ${unreadable.join(', ')}.`)
      if (skipped) messages.push(`${skipped} ${skipped === 1 ? 'file was' : 'files were'} skipped. Maximum ${MAX_ATTACHMENTS} attachments per message.`)
      return {
        attachments: [...current.attachments, ...added.slice(0, available)],
        attachmentNotice: messages.join(' '),
      }
    })
  }

  const handleSubmit = async (customPrompt?: string, customMode?: AgentMode, retryAttachments?: AttachedFile[]) => {
    const activeAttachments = retryAttachments ?? (customPrompt ? [] : attachments)
    const selectedMode = customMode ?? mode
    const text =
      (customPrompt ?? prompt).trim() ||
      (activeAttachments.length > 0 && selectedMode !== 'image'
        ? `Analyze the attached files: ${activeAttachments.map((f) => f.name).join(', ')}`
        : '')
    if (isRunning) return
    if (!text) {
      if (selectedMode === 'image') setAttachmentState(current => ({
        ...current, attachmentNotice: 'Describe the image you want to create or how to edit the reference.',
      }))
      return
    }
    if (settings.provider === 'builtin' && (selectedMode === 'image' || activeAttachments.some(file => file.image))) {
      setSettingsOpen(true)
      setAttachmentState(current => ({
        ...current,
        attachmentNotice: 'Choose a provider with a vision or image generation model to use images.',
      }))
      return
    }

    setMode(selectedMode)
    setPrompt('')
    if (!customPrompt) clearAttachments()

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
          ? activeAttachments.map(({ id, name, size, image }) => ({ id, name, size, ...(image ? { image } : {}) }))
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

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const targetSessionId = sessionId
    const usageContext = { sessionId: targetSessionId, messageId: assistantMsgId }
    const currentActiveArtifact = activeSession
      ? activeSession.artifacts.find((a) => a.id === activeSession.activeArtifactId) ??
        activeSession.artifacts[activeSession.artifacts.length - 1] ??
        null
      : null
    const priorHistory = activeSession ? activeSession.messages : []

    try {
      const completion = await runAgentTask(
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
            if (artifact.category === 'email') setWorkspaceTab('email')
            if (artifact.category === 'image') setWorkspaceTab('preview')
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
          currentArtifact: currentActiveArtifact?.category === 'image' ? null : currentActiveArtifact,
          history: priorHistory,
          attachments: activeAttachments,
          mcpServers,
          sessions,
          usageContext,
        },
      )
      controller.signal.throwIfAborted()

      updateSession(targetSessionId, (s) => ({
        ...s,
        status: 'completed',
        updatedAt: Date.now(),
        messages: s.messages.map((m) =>
          m.id === assistantMsgId ? { ...m, isStreaming: false } : m,
        ),
      }))
      const workflow = getWorkflow(settings)
      if (completion && workflow?.enabled && workflow.suggestionsEnabled !== false) {
        const step: AgentStep = {
          id: `${assistantMsgId}-suggestions`, kind: 'analyze', title: 'Suggest next actions',
          detail: getRoleModel(settings, 'suggestionsModel'), status: 'done', startedAt: Date.now(),
        }
        let suggestions: ChatMessage['suggestions']
        try {
          const result = await suggestLlmFollowups(settings, completion, controller.signal, usageContext)
          suggestions = { artifactId: completion.artifact?.id, items: result.items }
          step.output = [
            `${result.items.length} suggested next actions.`, result.usage && formatCachedTokens(result.usage),
          ].filter(Boolean).join(' ')
        } catch {
          step.status = 'error'
          step.output = 'Model suggestions unavailable. The response is ready.'
        }
        if (controller.signal.aborted) return
        step.finishedAt = Date.now()
        updateSession(targetSessionId, session => ({
          ...session,
          messages: session.messages.map(message => message.id === assistantMsgId ? {
            ...message, suggestions, steps: [...(message.steps ?? []), step],
          } : message),
        }))
      }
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
    clearAttachments()
    setActiveSessionId(null)
    setWorkspaceOpen(false)
    setWorkspaceMaximized(false)
    setPrompt('')
    if (!window.matchMedia('(min-width: 768px)').matches) setSidebarOpen(false)
  }

  const handleSelectSession = (id: string) => {
    if (id !== activeSessionId) {
      handleStop()
      setPrompt('')
      clearAttachments()
    }
    setActiveSessionId(id)
    const found = sessions.find((s) => s.id === id)
    if (id !== activeSessionId && found) {
      const lastUserMessage = found.messages.slice().reverse().find(message => message.role === 'user')
      setMode(lastUserMessage?.mode ?? found.mode ?? 'auto')
    }
    if (!window.matchMedia('(min-width: 768px)').matches) setSidebarOpen(false)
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
      clearAttachments()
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
    clearAttachments()
    setActiveSessionId(null)
    setWorkspaceOpen(false)
  }

  const handleRegenerateLast = () => {
    if (!activeSession || isRunning) return
    const lastUser = [...activeSession.messages].reverse().find((m) => m.role === 'user')
    if (!lastUser) return
    const images = lastUser.attachments?.flatMap(file => file.image ? [{
      ...file, type: file.image.mimeType, content: '',
    }] : []) ?? []
    handleSubmit(lastUser.content, lastUser.mode ?? activeSession.mode, images)
  }

  const handleAttachImage = (artifact: Artifact) => {
    const image = artifact.image
    if (!image) return
    const size = imageByteSize(image)
    setAttachmentState(current => {
      if (current.attachments.some(file => file.id === artifact.id)) return current
      if (size > MAX_ATTACHMENT_BYTES || current.attachments.length >= MAX_ATTACHMENTS) {
        const attachmentNotice = size > MAX_ATTACHMENT_BYTES ?
          'This image exceeds 2 MB. Download and resize it before attaching it.' :
          `You can attach up to ${MAX_ATTACHMENTS} files per message.`
        return { ...current, attachmentNotice }
      }
      return { attachments: [...current.attachments, {
        id: artifact.id, name: artifact.filename, size, type: image.mimeType, content: '', image,
      }], attachmentNotice: '' }
    })
    setWorkspaceOpen(false)
  }

  const handleInspectStep = (step: AgentStep) => {
    if (step.artifactId && activeSession) {
      updateSession(activeSession.id, (s) => ({
        ...s,
        activeArtifactId: step.artifactId!,
      }))
      const artifact = activeSession.artifacts.find(item => item.id === step.artifactId)
      setWorkspaceTab(step.snapshotMarkdown || artifact?.category === 'image' ? 'preview' : 'log')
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
  const suggested = activeSession?.messages.at(-1)?.suggestions
  const currentSuggestions = suggested?.artifactId === activeArtifactForModal?.id ? suggested : undefined
  const followups = currentSuggestions?.items ?? (activeArtifactForModal ? defaultFollowups : [])

  const composerProps = {
    prompt,
    mode,
    attachments,
    notice: attachmentNotice,
    onPrompt: setPrompt,
    onMode: setMode,
    onAttach: () => attachInputRef.current?.click(),
    onRemove: removeAttachment,
    onSubmit: () => { void handleSubmit() },
    onStop: handleStop,
  }

  if (!sessionStore) return <div role="status" className="p-5 text-sm">Loading workspace…</div>

  return (
    <div
      className="app-shell flex h-dvh w-screen overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {saveFailed && (
        <div role="alert" className="no-print fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded bg-red-800 p-3 text-sm text-white">
          Browser storage unavailable or full. Export a backup before closing this tab.
        </div>
      )}
      {/* Left Sidebar */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setSidebarOpen(false)}
          className="no-print fixed inset-0 z-40 bg-black/35 md:hidden"
        />
      )}
      <div className="no-print fixed inset-y-0 left-0 z-50 h-full md:static">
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
          onOpenUsage={() => setUsageOpen(true)}
        />
      </div>

      {/* Hidden Shared File Attachment Input */}
      <input
        ref={attachInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.txt,.csv,.json,.ts,.tsx,.js,.jsx,.py,.html,.css,.yml,.yaml,.png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(e) => {
          handleAttachFiles(e.target.files)
          e.target.value = ''
        }}
      />

      {/* Main Content + Live Workspace Split */}
      <div
        ref={splitContainerRef}
        className={`app-split relative flex min-w-0 flex-1 overflow-hidden ${isResizing ? 'select-none' : ''}`}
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
                    Drop files or images to attach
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
                  aria-label="Model & Agent Settings"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)]"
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
                      : getLlmModel(settings) || settings.provider}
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
                  <h2 className="text-center text-2xl font-bold tracking-tight sm:text-4xl">
                    What would you like to create?
                  </h2>
                  <p className="mt-2 max-w-lg text-center text-sm leading-relaxed text-[var(--text-secondary)]">
                    Build a document, analyze a file, or create an image.
                  </p>
                  <div className="mt-6 w-full">
                    <TaskComposer {...composerProps} />
                  </div>

                  {/* Starter Task Cards */}
                  <div className="mt-9 w-full">
                    <div
                      className="mb-3 text-xs font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Start with a template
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
                                      {att.image ? <img src={imageDataUrl(att.image)} alt="" className="h-8 w-8 rounded object-cover" /> :
                                        <Paperclip className="h-3 w-3" />}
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
                                    {art.image ? <ImageIcon aria-hidden="true" className="h-4 w-4" /> : <FileCode2 aria-hidden="true" className="h-4 w-4" />}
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
                        {activeArtifactForModal?.category !== 'image' && mode !== 'image' &&
                          followups.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => currentSuggestions ? setPrompt(suggestion) : handleSubmit(suggestion)}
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
                  <div className="mx-auto max-w-2xl">
                    <TaskComposer {...composerProps} followUp running={isRunning} />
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
            className="no-print hidden md:flex w-1.5 shrink-0 cursor-col-resize items-center justify-center transition-colors hover:bg-[var(--accent)]/30"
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
                ? 'workspace-container h-full w-full'
                : 'workspace-container fixed inset-0 z-40 h-full w-full md:static md:z-auto md:shrink-0'
            }
            style={
              !workspaceMaximized
                ? { width: undefined, flexBasis: `${workspaceWidthPct}%` }
                : undefined
            }
          >
            <WorkspacePanel
              key={activeSession.id}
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
              onAttachImage={handleAttachImage}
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
      {usageOpen && <UsageModal activeSessionId={activeSessionId} onClose={() => setUsageOpen(false)} />}

      {settingsOpen && <SettingsModal
        settings={settings}
        sessionCount={sessions.length}
        onClose={() => setSettingsOpen(false)}
        onChange={setSettings}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onClearAllSessions={handleClearAllSessions}
      />}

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
