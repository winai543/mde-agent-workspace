import { useState } from 'react'
import {
  Plus,
  Search,
  Trash2,
  Settings,
  Sun,
  Moon,
  Waves,
  PanelLeftClose,
  FileCode2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  MessageSquare,
  Pin,
  Pencil,
  Check,
  Plug,
  History,
  Square,
} from 'lucide-react'
import type { AgentSettings, MdeTheme, TaskSession } from '../types'

interface SidebarProps {
  sessions: TaskSession[]
  activeSessionId: string | null
  unreadSessionIds?: Set<string>
  settings: AgentSettings
  isOpen: boolean
  onClose: () => void
  onNewTask: () => void
  onSelectSession: (id: string) => void
  onStopSession?: (id: string) => void
  onDeleteSession: (id: string) => void
  onRenameSession: (id: string, title: string) => void
  onTogglePinSession: (id: string) => void
  onChangeTheme: (theme: MdeTheme) => void
  onOpenMcp: () => void
  mcpToolCount: number
  onOpenSettings: () => void
  onOpenUsage: () => void
}

export function Sidebar({
  sessions,
  activeSessionId,
  unreadSessionIds,
  settings,
  isOpen,
  onClose,
  onNewTask,
  onSelectSession,
  onStopSession,
  onDeleteSession,
  onRenameSession,
  onTogglePinSession,
  onChangeTheme,
  onOpenMcp,
  mcpToolCount,
  onOpenSettings,
  onOpenUsage,
}: SidebarProps) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')

  const filtered = sessions
    .filter((s) => s.title.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return b.updatedAt - a.updatedAt
    })

  const commitRename = (id: string) => {
    const trimmed = draftTitle.trim()
    if (trimmed) onRenameSession(id, trimmed)
    setEditingId(null)
  }

  if (!isOpen) return null

  return (
    <aside
      className="flex h-full w-[248px] shrink-0 flex-col border-r transition-colors"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={onNewTask}
          className="flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 7.5L12 3l8 4.5v9L12 21l-8-4.5v-9z" />
              <path d="M12 12l8-4.5" />
              <path d="M12 12v9" />
              <path d="M12 12L4 7.5" />
            </svg>
          </span>
          <span className="text-sm font-semibold leading-tight tracking-tight">
            MDE Agent Workspace
          </span>
        </button>

        <button
          type="button"
          onClick={onClose}
          title="Hide sidebar"
          className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New Task Action */}
      <div className="px-3 pb-2.5">
        <button
          type="button"
          onClick={onNewTask}
          className="flex w-full items-center justify-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium text-white shadow-xs transition-all hover:opacity-95 active:scale-[0.99]"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Plus className="h-4 w-4" />
          <span>New Task</span>
        </button>
      </div>

      {/* Search Sessions */}
      <div className="px-3 pb-2">
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
          />
        </div>
      </div>

      {/* Session List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1.5">
        <div
          className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          Tasks ({filtered.length})
        </div>

        {filtered.length === 0 ? (
          <div
            className="mt-4 rounded-xl border border-dashed px-3 py-6 text-center text-xs"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            <MessageSquare className="mx-auto mb-2 h-5 w-5 opacity-50" />
            No tasks in history yet
          </div>
        ) : (
          <ul className="space-y-1">
            {filtered.map((session) => {
              const isActive = session.id === activeSessionId
              const isEditing = editingId === session.id
              const isUnread = Boolean(unreadSessionIds?.has(session.id))
              return (
                <li key={session.id} className="group relative">
                  {isEditing ? (
                    <div
                      className="flex items-center gap-1 rounded-xl border px-2 py-1.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--accent)',
                      }}
                    >
                      <input
                        type="text"
                        autoFocus
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(session.id)
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        onBlur={() => commitRename(session.id)}
                        className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          commitRename(session.id)
                        }}
                        className="rounded p-1 hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectSession(session.id)}
                        className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors"
                        style={{
                          backgroundColor: isActive ? 'var(--bg-surface)' : 'transparent',
                          boxShadow: isActive ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                          border: isActive
                            ? '1px solid var(--border-hairline)'
                            : '1px solid transparent',
                        }}
                      >
                        <span className="mt-0.5 shrink-0">
                          {session.status === 'running' ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              style={{ color: 'var(--accent)' }}
                            />
                          ) : session.status === 'completed-with-warnings' ? (
                            <AlertCircle className="h-3.5 w-3.5 text-amber-500" aria-label="Completed with warnings" />
                          ) : session.pinned ? (
                            <Pin
                              className="h-3.5 w-3.5 fill-current"
                              style={{ color: 'var(--accent)' }}
                            />
                          ) : session.status === 'completed' ? (
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              style={{ color: 'var(--accent)' }}
                            />
                          ) : (
                            <MessageSquare
                              className="h-3.5 w-3.5"
                              style={{ color: 'var(--text-muted)' }}
                            />
                          )}
                        </span>
                        <div className="min-w-0 flex-1 pr-12">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium">{session.title}</span>
                            {isUnread && (
                              <span
                                title="Completed in background"
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: 'var(--accent)' }}
                              />
                            )}
                          </div>
                          <div
                            className="mt-0.5 flex items-center gap-2 text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {session.status === 'running' ? (
                              <span style={{ color: 'var(--accent)' }}>
                                {session.pendingRun?.remoteJobId ? 'Worker running…' : 'Running…'}
                              </span>
                            ) : (
                              <span>
                                {new Date(session.updatedAt).toLocaleTimeString('en-US', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                            {session.artifacts.length > 0 && (
                              <span className="inline-flex items-center gap-0.5">
                                <FileCode2 className="h-3 w-3" />
                                {session.artifacts.length}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-lg opacity-0 transition-opacity group-hover:opacity-100" style={{ backgroundColor: isActive ? 'var(--bg-surface)' : 'var(--bg-sidebar)' }}>
                        {session.status === 'running' && onStopSession && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onStopSession(session.id)
                            }}
                            title="Stop running task"
                            className="rounded-md p-1 text-red-500 hover:bg-red-500/10"
                          >
                            <Square className="h-3 w-3 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onTogglePinSession(session.id)
                          }}
                          title={session.pinned ? 'Unpin' : 'Pin'}
                          className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: session.pinned ? 'var(--accent)' : 'var(--text-muted)' }}
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setEditingId(session.id)
                            setDraftTitle(session.title)
                          }}
                          title="Rename"
                          className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteSession(session.id)
                          }}
                          title="Delete task"
                          className="rounded-md p-1 hover:bg-red-500/10 hover:text-red-500"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Footer: Theme & Settings */}
      <div
        className="border-t p-3 space-y-2.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div
          className="grid grid-cols-3 gap-1 rounded-lg p-1"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'ocean', label: 'Ocean', icon: Waves },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = settings.theme === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTheme(id)}
                className="flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-all"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                <Icon className="h-3 w-3" />
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={onOpenMcp}
          className="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors hover:border-[var(--accent)]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <span className="flex items-center gap-2 font-medium">
            <Plug className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            MCP Hub & Memory
          </span>
          <span
            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-ink)',
            }}
          >
            {mcpToolCount} tools
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <span className="flex items-center gap-2 font-medium">
            <Settings className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
            Model & Settings
          </span>
          <span
            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-ink)',
            }}
          >
            {settings.provider === 'builtin' ? 'Auto' : settings.provider}
          </span>
        </button>
        <button type="button" onClick={onOpenUsage}
          className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-hover)]">
          <History className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          Usage &amp; Logs
        </button>
      </div>
    </aside>
  )
}
