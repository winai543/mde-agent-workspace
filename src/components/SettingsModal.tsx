import { useRef, useState } from 'react'
import {
  X,
  Sparkles,
  KeyRound,
  Shield,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  Upload,
  Trash2,
  Database,
} from 'lucide-react'
import type { AgentSettings, LlmProvider, MdeTheme } from '../types'
import { testLlmConnection } from '../lib/agentEngine'

interface SettingsModalProps {
  open: boolean
  settings: AgentSettings
  sessionCount: number
  onClose: () => void
  onChange: (next: AgentSettings) => void
  onExportBackup: () => void
  onImportBackup: (jsonText: string) => void
  onClearAllSessions: () => void
}

const PROVIDERS: Array<{ id: LlmProvider; label: string; desc: string }> = [
  {
    id: 'builtin',
    label: 'Built-in Autonomous Engine',
    desc: 'Works out-of-the-box with no API key. Supports Dashboards, Slides, Architecture, Demos, CSV analysis & MJML Email.',
  },
  {
    id: 'openai',
    label: 'OpenAI API',
    desc: 'Connect GPT-4o / GPT-4o-mini with native streaming and ReAct MCP tool calling.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini API',
    desc: 'Connect Gemini 2.5 Flash / Pro with live SSE streaming and MCP function calling.',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-Compatible / Ollama',
    desc: 'Connect local LLMs (Ollama, LM Studio, vLLM) or OpenRouter endpoints.',
  },
]

export function SettingsModal({
  open,
  settings,
  sessionCount,
  onClose,
  onChange,
  onExportBackup,
  onImportBackup,
  onClearAllSessions,
}: SettingsModalProps) {
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  if (!open) return null

  const update = (patch: Partial<AgentSettings>) => {
    setTestResult(null)
    onChange({ ...settings, ...patch })
  }

  const handleTestConnection = async () => {
    setTesting(true)
    setTestResult(null)
    const result = await testLlmConnection(settings)
    setTestResult(result)
    setTesting(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">MDE Agent & Model Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] overflow-y-auto p-5 space-y-5">
          {/* Provider */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              AI Engine Provider
            </label>
            <div className="grid gap-2">
              {PROVIDERS.map((p) => {
                const active = settings.provider === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      update({
                        provider: p.id,
                        apiKey: active ? settings.apiKey : '',
                        model: active ? settings.model :
                          p.id === 'openai'
                            ? 'gpt-4o-mini'
                            : p.id === 'gemini'
                              ? 'gemini-2.5-flash'
                              : p.id === 'custom'
                                ? 'llama3.2'
                                : settings.model,
                      })
                    }
                    className="rounded-xl border p-3 text-left transition-all"
                    style={{
                      borderColor: active ? 'var(--accent)' : 'var(--border-hairline)',
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                    }}
                  >
                    <div className="text-xs font-semibold">{p.label}</div>
                    <div
                      className="mt-0.5 text-[11px]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {p.desc}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* API Credentials when external */}
          {settings.provider !== 'builtin' && (
            <div
              className="space-y-3 rounded-xl border p-3.5"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                API Credentials (key cleared on reload or provider change)
              </div>

              {settings.provider === 'custom' && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Base URL
                  </label>
                  <input
                    type="text"
                    value={settings.baseUrl}
                    onChange={(e) => update({ baseUrl: e.target.value, apiKey: '' })}
                    placeholder="http://localhost:11434/v1"
                    className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  API Key
                </label>
                <input
                  type="password"
                  value={settings.apiKey}
                  onChange={(e) => update({ apiKey: e.target.value })}
                  placeholder={
                    settings.provider === 'gemini'
                      ? 'AIza...'
                      : settings.provider === 'openai'
                        ? 'sk-...'
                        : 'Optional for local server'
                  }
                  className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Model Name
                </label>
                <input
                  type="text"
                  value={settings.model}
                  onChange={(e) => update({ model: e.target.value })}
                  placeholder={
                    settings.provider === 'gemini'
                      ? 'gemini-2.5-flash'
                      : settings.provider === 'openai'
                        ? 'gpt-4o-mini'
                        : 'llama3.2'
                  }
                  className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={testing}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />}
                  <span>Test Connection</span>
                </button>
              </div>

              {testResult && (
                <div
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                    testResult.ok
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-red-500/10 text-red-600 dark:text-red-400'
                  }`}
                >
                  {testResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                  <span>{testResult.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Custom Agent System Prompt */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              Custom Agent Instructions (Optional)
            </label>
            <textarea
              rows={2}
              value={settings.systemPrompt}
              onChange={(e) => update({ systemPrompt: e.target.value })}
              placeholder="e.g. Always write concise executive summaries, use USD currency, and include an action checklist..."
              className="w-full resize-none rounded-xl border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-hairline)',
              }}
            />
          </div>

          {/* MDE Rendering Options */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <Shield className="h-3.5 w-3.5" />
              MDE Engine & Sandbox
            </label>

            <div className="grid grid-cols-3 gap-2">
              {(['light', 'dark', 'ocean'] as MdeTheme[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => update({ theme: t })}
                  className="rounded-lg border py-2 text-xs font-medium capitalize transition-all"
                  style={{
                    borderColor:
                      settings.theme === t ? 'var(--accent)' : 'var(--border-hairline)',
                    backgroundColor:
                      settings.theme === t ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                  }}
                >
                  {t}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
              <div>
                <div className="font-medium">Allow Runnable Demo Sandbox (<code>allowDemos</code>)</div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Execute interactive HTML/JS demos inside MDE&apos;s isolated iframe sandbox
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.allowDemos}
                onChange={(e) => update({ allowDemos: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
          </div>

          {/* Workspace Data Backup & Restore */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <Database className="h-3.5 w-3.5" />
              Workspace Data ({sessionCount} session{sessionCount === 1 ? '' : 's'})
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportBackup}
                disabled={sessionCount === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Backup (.json)</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import Backup (.json)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const text = await file.text()
                  onImportBackup(text)
                  e.target.value = ''
                }}
              />

              {sessionCount > 0 && (
                confirmClear ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearAllSessions()
                      setConfirmClear(false)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirm Clear All</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear History</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>

        <div
          className="flex justify-end border-t px-5 py-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  )
}
