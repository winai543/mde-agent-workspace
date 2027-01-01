import type { AgentSettings, LlmProvider, LlmWorkflowSettings, MdeTheme } from '../types'

type EnvRecord = Record<string, string | boolean | undefined>

const VALID_PROVIDERS = new Set<LlmProvider>(['builtin', 'openai', 'gemini', 'custom'])
const VALID_THEMES = new Set<MdeTheme>(['light', 'dark', 'ocean'])

function readString(env: EnvRecord, key: string): string | undefined {
  const value = env[key]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function readBool(env: EnvRecord, key: string): boolean | undefined {
  const raw = readString(env, key)?.toLowerCase()
  if (raw === 'true' || raw === '1' || raw === 'yes') return true
  if (raw === 'false' || raw === '0' || raw === 'no') return false
  return undefined
}

/**
 * Builds partial AgentSettings from Vite/Node environment variables (.env).
 * API keys are only hydrated in development mode (env.DEV === true) so a
 * production static build (`vite build`) never embeds local secrets.
 */
export function readEnvSettings(env: EnvRecord): Partial<AgentSettings> {
  const patch: Partial<AgentSettings> = {}

  const provider = readString(env, 'VITE_LLM_PROVIDER') as LlmProvider | undefined
  if (provider && VALID_PROVIDERS.has(provider)) {
    patch.provider = provider
  }

  const isDev = env.DEV === true || env.DEV === 'true'
  if (isDev) {
    const apiKey = readString(env, 'VITE_LLM_API_KEY')
    if (apiKey) patch.apiKey = apiKey
  }

  const baseUrl = readString(env, 'VITE_LLM_BASE_URL')
  if (baseUrl) patch.baseUrl = baseUrl

  const model = readString(env, 'VITE_LLM_MODEL')
  if (model) {
    patch.model = model
    if (patch.provider && patch.provider !== 'builtin') {
      patch.modelsByProvider = { [patch.provider]: model }
    }
  }

  const imageModel = readString(env, 'VITE_LLM_IMAGE_MODEL')
  if (imageModel && patch.provider && patch.provider !== 'builtin') {
    patch.imageModelsByProvider = { [patch.provider]: imageModel }
  }

  const openaiMode = readString(env, 'VITE_OPENAI_API_MODE')
  if (openaiMode === 'chat' || openaiMode === 'responses') {
    patch.openaiApiMode = openaiMode
  }

  const geminiVersion = readString(env, 'VITE_GEMINI_API_VERSION')
  if (geminiVersion === 'v1' || geminiVersion === 'v1beta') {
    patch.geminiApiVersion = geminiVersion
  }

  const workflowEnabled = readBool(env, 'VITE_WORKFLOW_ENABLED')
  const plannerModel = readString(env, 'VITE_PLANNER_MODEL')
  const suggestionsModel = readString(env, 'VITE_SUGGESTIONS_MODEL')
  const suggestionsEnabled = readBool(env, 'VITE_SUGGESTIONS_ENABLED')
  if (
    patch.provider &&
    patch.provider !== 'builtin' &&
    (workflowEnabled !== undefined ||
      plannerModel !== undefined ||
      suggestionsModel !== undefined ||
      suggestionsEnabled !== undefined)
  ) {
    const wf: LlmWorkflowSettings = {}
    if (workflowEnabled !== undefined) wf.enabled = workflowEnabled
    if (plannerModel !== undefined) wf.plannerModel = plannerModel
    if (suggestionsModel !== undefined) wf.suggestionsModel = suggestionsModel
    if (suggestionsEnabled !== undefined) wf.suggestionsEnabled = suggestionsEnabled
    patch.workflowByProvider = { [patch.provider]: wf }
  }

  const theme = readString(env, 'VITE_APP_THEME') as MdeTheme | undefined
  if (theme && VALID_THEMES.has(theme)) {
    patch.theme = theme
  }

  const systemPrompt = readString(env, 'VITE_SYSTEM_PROMPT')
  if (systemPrompt) patch.systemPrompt = systemPrompt

  const allowDemos = readBool(env, 'VITE_ALLOW_DEMOS')
  if (allowDemos !== undefined) patch.allowDemos = allowDemos

  const bgWorkerUrl = readString(env, 'VITE_BACKGROUND_WORKER_URL')
  if (bgWorkerUrl) patch.backgroundWorkerUrl = bgWorkerUrl

  const bgNotif = readBool(env, 'VITE_BACKGROUND_NOTIFICATIONS')
  if (bgNotif !== undefined) patch.backgroundNotifications = bgNotif

  return patch
}

export function mergeSettingsWithEnv(
  defaults: AgentSettings,
  envPatch: Partial<AgentSettings>,
  saved?: Partial<AgentSettings> | null,
): AgentSettings {
  const base: AgentSettings = {
    ...defaults,
    ...envPatch,
    modelsByProvider: {
      ...(defaults.modelsByProvider ?? {}),
      ...(envPatch.modelsByProvider ?? {}),
    },
    imageModelsByProvider: {
      ...(defaults.imageModelsByProvider ?? {}),
      ...(envPatch.imageModelsByProvider ?? {}),
    },
    workflowByProvider: {
      ...(defaults.workflowByProvider ?? {}),
      ...(envPatch.workflowByProvider ?? {}),
    },
  }

  if (!saved) return base

  return {
    ...base,
    ...saved,
    // apiKey is never stored in localStorage; keep dev .env key when present
    apiKey: envPatch.apiKey ?? '',
    modelsByProvider: {
      ...(base.modelsByProvider ?? {}),
      ...(saved.modelsByProvider ?? {}),
    },
    imageModelsByProvider: {
      ...(base.imageModelsByProvider ?? {}),
      ...(saved.imageModelsByProvider ?? {}),
    },
    workflowByProvider: {
      ...(base.workflowByProvider ?? {}),
      ...(saved.workflowByProvider ?? {}),
    },
  }
}
