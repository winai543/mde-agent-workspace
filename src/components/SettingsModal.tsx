import { ModalDialog } from './ModalDialog'
import { ModelIdPicker } from './ModelIdPicker'
import { OptionPicker } from './OptionPicker'
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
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
  Activity,
  Bell,
  Server,
} from 'lucide-react'
import type { AgentSettings, LlmProvider, LlmWorkflowSettings, MdeTheme } from '../types'
import { testLlmConnection } from '../lib/llmClient'
import { getWorkflow } from '../lib/llmWorkflow'
import {
  checkWorkerHealth,
  getNotificationPermission,
  requestNotificationPermission,
} from '../lib/backgroundRunner'
import {
  customEndpoints, defaultImageModels, defaultModels, getImageModel, getLlmModel, listLlmModels, switchLlmProvider,
} from '../lib/llmSettings'

interface SettingsModalProps {
  settings: AgentSettings
  sessionCount: number
  onClose: () => void
  onChange: Dispatch<SetStateAction<AgentSettings>>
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
    desc: 'Use Chat Completions or Responses with your OpenAI account.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini API',
    desc: 'Use Gemini text models with the stable or beta API.',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-Compatible / Ollama',
    desc: 'Connect local LLMs (Ollama, LM Studio, vLLM) or OpenRouter endpoints.',
  },
]

const suggestedModels: Record<LlmProvider, string[]> = {
  builtin: [],
  openai: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5-mini', 'gpt-5.2'],
  gemini: ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'],
  custom: [],
}

const suggestedImageModels: Record<LlmProvider, string[]> = {
  builtin: [],
  openai: [defaultImageModels.openai, 'gpt-image-1.5'],
  gemini: [defaultImageModels.gemini, 'gemini-nano-banana-3'],
  custom: [],
}

export function SettingsModal({
  settings,
  sessionCount,
  onClose,
  onChange,
  onExportBackup,
  onImportBackup,
  onClearAllSessions,
}: SettingsModalProps) {
  const [pending, setPending] = useState<'list' | 'images' | 'test' | null>(null)
  const [models, setModels] = useState<string[] | null>(null)
  const [imageModels, setImageModels] = useState<string[] | null>(null)
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [workerTesting, setWorkerTesting] = useState(false)
  const [workerResult, setWorkerResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [notifPerm, setNotifPerm] = useState(getNotificationPermission)
  const [confirmClear, setConfirmClear] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const workflow = getWorkflow(settings)
  const textModels = models ?? (settings.provider === 'custom' && settings.baseUrl === customEndpoints[0].url ?
    [defaultModels.custom] : suggestedModels[settings.provider])

  useEffect(() => () => requestRef.current?.abort(), [])

  const updateLlm = (next: AgentSettings, resetModels = false) => {
    requestRef.current?.abort()
    requestRef.current = null
    setPending(null)
    setResult(null)
    if (resetModels) {
      setModels(null)
      setImageModels(null)
    }
    onChange(next)
  }

  const updateWorkflow = (patch: Partial<LlmWorkflowSettings>) => updateLlm({
    ...settings,
    workflowByProvider: { ...settings.workflowByProvider, [settings.provider]: { ...workflow, ...patch } },
  })

  const checkProvider = async (action: 'list' | 'images' | 'test') => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(action === 'test' ? 90000 : 20000)])
    setPending(action)
    setResult(null)
    try {
      if (action === 'test') {
        const message = await testLlmConnection(settings, signal)
        if (!controller.signal.aborted) setResult({ ok: true, message })
        return
      }
      const images = action === 'images'
      const available = await listLlmModels(settings, signal, images)
      if (controller.signal.aborted) return
      if (images) setImageModels(available)
      else setModels(available)
      const currentModel = images ? getImageModel(settings) : getLlmModel(settings)
      if (available.length === 1 && !currentModel) {
        onChange((current) => images ? {
          ...current, imageModelsByProvider: { ...current.imageModelsByProvider, [current.provider]: available[0] },
        } : { ...current, model: available[0] })
      }
      setResult({
        ok: available.length > 0,
        message: available.length === 0 ? 'The provider returned no models. You can enter a model ID manually.' :
          currentModel && !available.includes(currentModel) ? 'The current model is missing from the list. Select an available model or test the ID manually.' :
            `Found ${available.length} model${available.length === 1 ? '' : 's'}.`,
      })
    } catch (error) {
      if (controller.signal.aborted) return
      const message = signal.aborted ? 'The provider took too long to respond. Try again.' :
        error instanceof TypeError ? 'Could not reach the provider. Check the endpoint, network, and browser CORS settings.' :
          error instanceof Error ? error.message : 'Could not connect to the model provider.'
      setResult({ ok: false, message })
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        setPending(null)
      }
    }
  }

  const fieldClass = 'w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs outline-none focus:border-[var(--accent)]'
  const actionClass = 'inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-50'

  return (
    <ModalDialog labelId="agent-settings-title" className="max-w-lg" onClose={onClose}>
        <div
          className="flex shrink-0 items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 id="agent-settings-title" className="text-sm font-semibold">MDE Agent & Model Settings</h2>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X aria-hidden="true" className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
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
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) updateLlm(switchLlmProvider(settings, p.id), true)
                    }}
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
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Endpoint presets">
                    {customEndpoints.map(({ name, url }) => (
                      <button
                        key={url}
                        type="button"
                        className={actionClass}
                        aria-pressed={settings.baseUrl === url}
                        onClick={() => {
                          if (settings.baseUrl !== url) updateLlm({
                            ...settings, baseUrl: url, apiKey: '', model: name === 'Ollama' ? defaultModels.custom : '',
                          }, true)
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <label className="block space-y-1 text-xs">
                    <span>Base URL</span>
                    <input
                      type="url"
                      value={settings.baseUrl}
                      onChange={(event) => updateLlm({ ...settings, baseUrl: event.target.value, apiKey: '' }, true)}
                      placeholder={customEndpoints[0].url}
                      className={fieldClass}
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1 text-xs">
                <span>API key {settings.provider === 'custom' ? '(if required by the server)' : ''}</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.apiKey}
                  onChange={(event) => updateLlm({ ...settings, apiKey: event.target.value }, true)}
                  className={fieldClass}
                />
              </label>

              {settings.provider === 'gemini' && (
                <OptionPicker
                  label="Gemini API version"
                  options={[{ id: 'v1beta', label: 'v1beta · Beta' }, { id: 'v1', label: 'v1 · Stable' }]}
                  value={settings.geminiApiVersion ?? 'v1beta'}
                  onChange={(value) => updateLlm({
                    ...settings, geminiApiVersion: value === 'v1' ? 'v1' : 'v1beta',
                  }, true)}
                />
              )}

              {settings.provider === 'openai' && (
                <OptionPicker
                  label="OpenAI API"
                  options={[{ id: 'chat', label: 'Chat Completions' }, { id: 'responses', label: 'Responses' }]}
                  value={settings.openaiApiMode ?? 'chat'}
                  onChange={(value) => updateLlm({
                    ...settings, openaiApiMode: value === 'responses' ? 'responses' : 'chat',
                  })}
                />
              )}

              <ModelIdPicker
                key={settings.provider}
                label="Model ID"
                value={settings.model}
                placeholder={settings.provider === 'custom' ? 'Enter a model ID' : defaultModels[settings.provider]}
                options={textModels}
                onChange={model => updateLlm({ ...settings, model })}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={actionClass} disabled={pending !== null} onClick={() => checkProvider('list')}>
                  {pending === 'list' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {pending === 'list' ? 'Loading Models…' : 'Load Models'}
                </button>
                <button type="button" className={actionClass} disabled={pending !== null} onClick={() => checkProvider('test')}>
                  {pending === 'test' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {pending === 'test' ? 'Testing Model…' : 'Test Model'}
                </button>
              </div>

              <details className="text-xs">
                <summary className="cursor-pointer py-1 font-medium">Workflow models</summary>
                <div className="space-y-3 pt-2">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={workflow?.enabled === true}
                      onChange={event => updateWorkflow({ enabled: event.target.checked })} />
                    Plan tasks and select MCP tools with an LLM
                  </label>
                  {workflow?.enabled && (
                    <>
                      <ModelIdPicker key={`${settings.provider}-planner`} label="Planning model ID"
                        value={workflow.plannerModel ?? ''} placeholder="Use the main model" options={textModels}
                        onChange={plannerModel => updateWorkflow({ plannerModel })} />
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={workflow.suggestionsEnabled !== false}
                          onChange={event => updateWorkflow({ suggestionsEnabled: event.target.checked })} />
                        Generate follow-up suggestions
                      </label>
                      {workflow.suggestionsEnabled !== false && (
                        <ModelIdPicker key={`${settings.provider}-suggestions`} label="Suggestions model ID"
                          value={workflow.suggestionsModel ?? ''} placeholder="Use the main model" options={textModels}
                          onChange={suggestionsModel => updateWorkflow({ suggestionsModel })} />
                      )}
                      <p style={{ color: 'var(--text-secondary)' }}>
                        These roles use the selected provider and may add a request each. The main model writes the result and calls the selected tools.
                      </p>
                    </>
                  )}
                </div>
              </details>

              <details className="text-xs">
                <summary className="cursor-pointer py-1 font-medium">Image generation</summary>
                <div className="space-y-2 pt-2">
                  <ModelIdPicker
                    key={settings.provider}
                    label="Image model ID"
                    value={settings.imageModelsByProvider?.[settings.provider] ?? ''}
                    placeholder={defaultImageModels[settings.provider] || 'Enter an image model ID'}
                    options={imageModels ?? suggestedImageModels[settings.provider]}
                    onChange={model => updateLlm({
                      ...settings, imageModelsByProvider: { ...settings.imageModelsByProvider, [settings.provider]: model },
                    })}
                  />
                  <button type="button" className={actionClass} disabled={pending !== null} onClick={() => checkProvider('images')}>
                    {pending === 'images' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {pending === 'images' ? 'Loading Image Models…' : 'Load Image Models'}
                  </button>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    Attach images in chat to analyze them with the main model. Use Create Image mode for image generation and edits.
                  </p>
                </div>
              </details>

              <details className="text-xs">
                <summary className="cursor-pointer py-1 font-medium">Compatibility options</summary>
                <div className="space-y-2 pt-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.llmStreaming !== false}
                      onChange={(event) => updateLlm({ ...settings, llmStreaming: event.target.checked })}
                    />
                    Stream text responses
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={settings.llmTools !== false}
                      onChange={(event) => updateLlm({ ...settings, llmTools: event.target.checked })}
                    />
                    Allow the model to call enabled MCP tools
                  </label>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    The agent waits for complete responses during MCP tool calls.
                  </p>
                </div>
              </details>

              {result && (
                <div role="status" className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                  result.ok ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' :
                    'bg-red-500/10 text-red-600 dark:text-red-400'
                }`}>
                  {result.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
                  <span>{result.message}</span>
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
              onChange={(e) => onChange({ ...settings, systemPrompt: e.target.value })}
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
                  onClick={() => onChange({ ...settings, theme: t })}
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
                onChange={(e) => onChange({ ...settings, allowDemos: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>
          </div>

          {/* Background Execution & Notifications */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <Server className="h-3.5 w-3.5" />
              Background Execution &amp; Notifications
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs" style={{ borderColor: 'var(--border-hairline)' }}>
              <div className="pr-3">
                <div className="flex items-center gap-1.5 font-medium">
                  <Bell className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>Desktop notifications for background tasks</span>
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Notify when a task finishes while you are in another chat or tab
                  {notifPerm === 'denied' ? ' (blocked in browser settings)' : ''}
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.backgroundNotifications)}
                disabled={notifPerm === 'unsupported' || notifPerm === 'denied'}
                onChange={async (e) => {
                  const enabled = e.target.checked
                  if (enabled && notifPerm === 'default') {
                    const perm = await requestNotificationPermission()
                    setNotifPerm(perm)
                    if (perm !== 'granted') return
                  }
                  onChange({ ...settings, backgroundNotifications: enabled })
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
            </label>

            <div className="space-y-2 rounded-xl border p-3.5 text-xs" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-subtle)' }}>
              <div className="font-medium">Remote Background Worker URL (Optional · Survives Browser Close)</div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Switching chats already runs tasks concurrently in the background. To keep jobs running even after{' '}
                <strong>completely closing the browser</strong>, start the optional worker with{' '}
                <code>npm run worker</code> and enter its URL below (e.g. <code>http://localhost:8787</code>).
              </p>
              <label className="block space-y-1">
                <span>Worker access token</span>
                <input
                  type="password"
                  autoComplete="off"
                  value={settings.backgroundWorkerToken ?? ''}
                  onChange={event => {
                    onChange({ ...settings, backgroundWorkerToken: event.target.value })
                    setWorkerResult(null)
                  }}
                  className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs"
                  placeholder="Required for authenticated workers"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={settings.backgroundWorkerUrl ?? ''}
                  onChange={(e) => {
                    onChange({ ...settings, backgroundWorkerUrl: e.target.value, backgroundWorkerToken: undefined })
                    setWorkerResult(null)
                  }}
                  placeholder="http://localhost:8787 (leave empty for browser-only)"
                  className="min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
                <button
                  type="button"
                  disabled={workerTesting || !(settings.backgroundWorkerUrl ?? '').trim()}
                  onClick={async () => {
                    setWorkerTesting(true)
                    setWorkerResult(null)
                    const res = await checkWorkerHealth(settings.backgroundWorkerUrl ?? '', undefined, settings.backgroundWorkerToken)
                    setWorkerResult({
                      ok: res.ok,
                      message: res.ok
                        ? `Worker online (v${res.version ?? '1.0'}, ${res.activeJobs ?? 0} active job(s))`
                        : res.error ?? 'Worker unreachable',
                    })
                    setWorkerTesting(false)
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  {workerTesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
                  <span>Test Worker</span>
                </button>
              </div>
              {workerResult && (
                <div className={`flex items-center gap-1.5 text-[11px] ${workerResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {workerResult.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span>{workerResult.message}</span>
                </div>
              )}
            </div>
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
          className="flex shrink-0 justify-end border-t px-5 py-3"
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
    </ModalDialog>
  )
}
