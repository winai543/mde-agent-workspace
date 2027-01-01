import { collectNumber, numericStats } from './numericStats.ts'
import type {
  AgentMemoryFact,
  Artifact,
  AttachedFile,
  McpCapabilities,
  McpPromptArgument,
  McpPromptSchema,
  McpResourceSchema,
  McpServerConfig,
  McpToolAnnotations,
  McpToolSchema,
  MdeTheme,
  TaskSession,
} from '../types'

const MCP_SERVERS_STORAGE_KEY = 'mde-agent-mcp-servers-v1'
const MEMORY_STORAGE_KEY = 'mde-agent-memory-v1'
export const MCP_PROTOCOL_VERSION = '2025-03-26'
const MAX_PAGINATION_PAGES = 20

export interface McpRuntimeContext {
  activeArtifact?: Artifact | null
  browserSessionKey?: string
  attachments?: AttachedFile[]
  sessions?: TaskSession[]
  theme?: MdeTheme
  onUpdateActiveArtifact?: (markdown: string) => void
}

export interface McpCallResult {
  ok: boolean
  serverId: string
  serverName: string
  toolName: string
  content: string
  data?: unknown
  durationMs: number
}

export interface McpResourceReadResult {
  ok: boolean
  uri: string
  mimeType?: string
  content: string
  durationMs: number
}

export interface McpPromptMessage {
  role: string
  text: string
}

export interface McpPromptGetResult {
  ok: boolean
  name: string
  description?: string
  messages: McpPromptMessage[]
  combinedText: string
  durationMs: number
}

export interface McpDiscoveryResult {
  ok: boolean
  tools: McpToolSchema[]
  resources: McpResourceSchema[]
  prompts: McpPromptSchema[]
  serverInfo?: { name?: string; version?: string }
  protocolVersion?: string
  capabilities?: McpCapabilities
  instructions?: string
  latencyMs?: number
  error?: string
}

export interface ParsedMcpConfigEntry {
  name: string
  url: string
  headers?: Record<string, string>
}

export interface ParsedMcpConfigResult {
  entries: ParsedMcpConfigEntry[]
  skippedStdio: string[]
  invalid: string[]
}

// ============================================================================
// Persistent Workspace Memory
// ============================================================================

export function loadMemoryFacts(): AgentMemoryFact[] {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY)
    const facts = raw ? JSON.parse(raw) : []
    return Array.isArray(facts)
      ? facts.filter((f) => typeof f?.key === 'string' && typeof f.value === 'string')
      : []
  } catch {
    return []
  }
}

export function saveMemoryFacts(facts: AgentMemoryFact[]) {
  try {
    localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(facts.slice(0, 100)))
  } catch {
    // ignore quota
  }
}

export function upsertMemoryFact(key: string, value: string): AgentMemoryFact {
  const facts = loadMemoryFacts()
  const norm = key.trim().toLowerCase()
  const existingIdx = facts.findIndex((f) => f.key.toLowerCase() === norm)
  const fact: AgentMemoryFact = {
    id:
      existingIdx >= 0
        ? facts[existingIdx].id
        : `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    key: key.trim(),
    value: value.trim(),
    createdAt: Date.now(),
  }
  if (existingIdx >= 0) {
    facts[existingIdx] = fact
  } else {
    facts.unshift(fact)
  }
  saveMemoryFacts(facts)
  return fact
}

export function removeMemoryFact(id: string): AgentMemoryFact[] {
  const next = loadMemoryFacts().filter((f) => f.id !== id)
  saveMemoryFacts(next)
  return next
}

export function removeMemoryFactByKey(key: string): { removed: boolean; facts: AgentMemoryFact[] } {
  const norm = key.trim().toLowerCase()
  const prev = loadMemoryFacts()
  const next = prev.filter((f) => f.key.toLowerCase() !== norm)
  if (next.length !== prev.length) {
    saveMemoryFacts(next)
    return { removed: true, facts: next }
  }
  return { removed: false, facts: prev }
}

export function clearAllMemoryFacts(): AgentMemoryFact[] {
  saveMemoryFacts([])
  return []
}

export function recallMemoryFacts(query = ''): AgentMemoryFact[] {
  const all = loadMemoryFacts()
  const q = query.trim().toLowerCase()
  if (!q) return all.slice(0, 10)
  const matched = all.filter(
    (f) =>
      f.key.toLowerCase().includes(q) ||
      f.value.toLowerCase().includes(q) ||
      q.includes(f.key.toLowerCase()),
  )
  return (matched.length > 0 ? matched : all).slice(0, 8)
}

// ============================================================================
// Built-in Smart MCP Servers
// ============================================================================

export function getBuiltinMcpServers(): McpServerConfig[] {
  return [
    {
      id: 'mde-studio-mcp',
      name: 'MDE Studio Server',
      description:
        'Validate MDE directives, compile responsive MJML emails, inspect documents, and provide workspace resources & prompt templates.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'mde-studio-mcp', version: '2.0.0' },
      capabilities: { tools: true, resources: true, prompts: true },
      addedAt: 0,
      tools: [
        {
          name: 'mde_validate',
          description:
            'Validate MDE Markdown source against registered MDE & MDE UI directive schemas and return structured diagnostics.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              markdown: {
                type: 'string',
                description: 'MDE Markdown content to validate (defaults to active artifact if omitted).',
              },
            },
          },
        },
        {
          name: 'mde_compile_email',
          description:
            'Compile MDE Markdown into responsive MJML & Email HTML and return subject, preview text, and compiler diagnostics.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              markdown: {
                type: 'string',
                description: 'MDE Markdown content to compile as email (defaults to active artifact).',
              },
            },
          },
        },
        {
          name: 'mde_inspect_document',
          description:
            'Extract structural outline, headings, MDE UI components used (charts, dashboards, slides, demos), and checklist progress.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              markdown: {
                type: 'string',
                description: 'MDE Markdown content to inspect (defaults to active artifact).',
              },
            },
          },
        },
        {
          name: 'mde_read_source',
          description: 'Read text from a current attachment or the active document, including text beyond the prompt preview. Use a literal query to locate relevant passages or follow nextOffset to read sequentially.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              filename: { type: 'string', description: 'Exact attached filename. Omit to read the active document.' },
              query: { type: 'string', description: 'Optional case-insensitive literal to find.' },
              offset: { type: 'integer', description: 'Character offset to start from, initially 0.' },
            },
          },
        },
        {
          name: 'mde_patch_artifact',
          description:
            'Apply targeted search-and-replace edits directly to the active workspace artifact without rewriting the whole document. Much faster and uses far fewer tokens for follow-up fixes (sorting, updating numbers/charts/KPIs, adding sections).',
          annotations: { readOnlyHint: false, idempotentHint: false },
          inputSchema: {
            type: 'object',
            properties: {
              find: {
                type: 'string',
                description: 'Exact existing text in the active artifact to replace (for a single edit).',
              },
              replace: {
                type: 'string',
                description: 'Replacement text for "find" (empty string to delete).',
              },
              editsJson: {
                type: 'string',
                description:
                  'Optional JSON array of multiple edits: [{"find":"...","replace":"..."}] applied in order.',
              },
            },
          },
        },
      ],
      resources: [
        {
          uri: 'mde://workspace/active-artifact',
          name: 'Active Workspace Artifact',
          description: 'Current MDE Markdown source and metadata of the open document.',
          mimeType: 'text/markdown',
        },
        {
          uri: 'mde://workspace/sessions',
          name: 'Workspace Sessions Index',
          description: 'Summary of saved sessions and artifacts in this browser workspace.',
          mimeType: 'application/json',
        },
      ],
      prompts: [
        {
          name: 'audit_document',
          title: 'Audit Active MDE Document',
          description: 'Inspect and validate the current artifact for structure, directives, and clarity.',
          arguments: [
            { name: 'focus', description: 'Optional focus area (e.g. layout, charts, email, readability)', required: false },
          ],
        },
        {
          name: 'convert_to_slides',
          title: 'Convert Document to Slide Deck',
          description: 'Transform the active artifact into an executive MDE presentation deck.',
          arguments: [
            { name: 'audience', description: 'Target audience (e.g. executives, engineers, customers)', required: false },
            { name: 'slides', description: 'Target number of slides (e.g. 6)', required: false },
          ],
        },
      ],
    },
    {
      id: 'data-analytics-mcp',
      name: 'Data & Finance Analytics',
      description:
        'Compute dataset statistics, deterministic ROI/CAGR/Payback metrics, and validated MDE chart JSON specs.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'data-analytics-mcp', version: '2.0.0' },
      capabilities: { tools: true, prompts: true },
      addedAt: 0,
      tools: [
        {
          name: 'calculate_financial_metrics',
          description:
            'Deterministically compute ROI %, annual savings, payback period (months), net gain, or CAGR from numeric inputs.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              investment: { type: 'number', description: 'Total investment or annual platform cost' },
              returnAmount: { type: 'number', description: 'Total return or annual savings' },
              years: { type: 'number', description: 'Optional number of years for CAGR calculation' },
            },
            required: ['investment', 'returnAmount'],
          },
        },
        {
          name: 'analyze_dataset',
          description:
            'Compute sum, average, min, max, and period-over-period growth rate for a numeric array and labels.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              labels: { type: 'string', description: 'Comma-separated labels (e.g. Jan,Feb,Mar,Apr)' },
              values: { type: 'string', description: 'Comma-separated numeric values (e.g. 120,145,160,195)' },
            },
            required: ['values'],
          },
        },
        {
          name: 'generate_chart_block',
          description:
            'Generate a validated MDE ```chart fenced code block JSON for bar, line, area, donut, gauge, or combo charts.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['bar', 'line', 'area', 'donut', 'gauge', 'horizontal-bar'],
                description: 'MDE chart type',
              },
              title: { type: 'string', description: 'Chart title' },
              labels: { type: 'string', description: 'Comma-separated labels' },
              values: { type: 'string', description: 'Comma-separated numeric values' },
            },
            required: ['type', 'values'],
          },
        },
      ],
      prompts: [
        {
          name: 'executive_kpi_dashboard',
          title: 'Executive KPI Dashboard',
          description: 'Build an executive dashboard using deterministic financial & dataset calculations.',
          arguments: [
            { name: 'topic', description: 'Business domain or quarter (e.g. Q4 SaaS Revenue)', required: true },
            { name: 'metrics', description: 'Key numbers or raw CSV/values to analyze', required: false },
          ],
        },
      ],
    },
    {
      id: 'workspace-memory-mcp',
      name: 'Workspace Memory & Search',
      description:
        'Persist user/org facts across sessions, forget outdated facts, and search past workspace artifacts by keyword.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'workspace-memory-mcp', version: '2.0.0' },
      capabilities: { tools: true, resources: true },
      addedAt: 0,
      tools: [
        {
          name: 'memory_save_fact',
          description:
            'Save a persistent fact or preference into Workspace Memory so the agent remembers it in future sessions.',
          annotations: { readOnlyHint: false, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Short label or topic (e.g. company_name, currency, tone)' },
              value: { type: 'string', description: 'The fact or preference value to remember' },
            },
            required: ['key', 'value'],
          },
        },
        {
          name: 'memory_recall',
          description: 'Search and retrieve saved facts and preferences from Workspace Memory.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Optional keyword to filter recalled facts' },
            },
          },
        },
        {
          name: 'memory_delete_fact',
          description: 'Delete a saved fact from Workspace Memory by its exact key.',
          annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Exact key of the memory fact to remove' },
            },
            required: ['key'],
          },
        },
        {
          name: 'workspace_search_artifacts',
          description: 'Search across all past session artifacts by keyword and return matching filenames and snippets.',
          annotations: { readOnlyHint: true, idempotentHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Keyword to search in past workspace artifacts' },
            },
            required: ['query'],
          },
        },
      ],
      resources: [
        {
          uri: 'mde://memory/facts',
          name: 'Saved Workspace Memory',
          description: 'All persistent key-value facts currently stored in Workspace Memory.',
          mimeType: 'application/json',
        },
      ],
    },
    {
      id: 'web-fetch-mcp',
      name: 'Web Context Fetcher',
      description:
        'Fetch public HTTPS JSON, text, or raw Markdown endpoints (CORS-permitting) into MDE documents.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'web-fetch-mcp', version: '2.0.0' },
      capabilities: { tools: true },
      addedAt: 0,
      tools: [
        {
          name: 'fetch_public_url',
          description:
            'Fetch text, JSON, or Markdown content from a public HTTPS URL (subject to browser CORS policy).',
          annotations: { readOnlyHint: true, openWorldHint: true },
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Public https:// URL to fetch' },
              maxChars: { type: 'number', description: 'Maximum characters to return (default 4000, max 12000)' },
            },
            required: ['url'],
          },
        },
      ],
    },
  ]
}

export const DEFAULT_BROWSER_MCP_ID = 'browser-automation-mcp'
export const DEFAULT_BROWSER_MCP_URL = 'http://127.0.0.1:8788/mcp'

export function isWorkspaceBrowserMcp(server: Pick<McpServerConfig, 'id' | 'kind' | 'serverInfo'>) {
  return server.kind === 'external' && (server.id === DEFAULT_BROWSER_MCP_ID || server.serverInfo?.name === DEFAULT_BROWSER_MCP_ID)
}

export function getDefaultExternalMcpServers(browserMcpUrl?: string): McpServerConfig[] {
  const url = browserMcpUrl?.trim() || DEFAULT_BROWSER_MCP_URL
  return [
    {
      id: DEFAULT_BROWSER_MCP_ID,
      name: 'Browser Automation MCP',
      description:
        'Playwright browser for web search, navigation, form interaction, content extraction, screenshots, and tabs.',
      kind: 'external',
      enabled: true,
      url,
      status: 'disconnected',
      lastError: 'Not connected yet. Run "npm run mcp:browser" in terminal, then click Refresh.',
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: true, resources: true, prompts: true },
      tools: [],
      addedAt: 0,
    },
  ]
}

export function isEphemeralMcpServer(server: Pick<McpServerConfig, 'kind' | 'headers' | 'url'>): boolean {
  if (server.kind === 'builtin') return false
  return Object.keys(server.headers ?? {}).length > 0 || /[?#@]/.test(server.url ?? '')
}

function canPersistServer(server: McpServerConfig) {
  return !isEphemeralMcpServer(server)
}

export function loadMcpServers(browserMcpUrl?: string): McpServerConfig[] {
  const builtins = getBuiltinMcpServers()
  const defaultExternals = getDefaultExternalMcpServers(browserMcpUrl)
  try {
    const raw = localStorage.getItem(MCP_SERVERS_STORAGE_KEY)
    if (!raw) return [...builtins, ...defaultExternals]
    const saved = JSON.parse(raw) as McpServerConfig[]
    const savedMap = new Map(saved.map((s) => [s.id, s]))

    const mergedBuiltins = builtins.map((b) => {
      const prev = savedMap.get(b.id)
      if (!prev) return b
      const validToolNames = new Set(b.tools.map((t) => t.name))
      const disabledTools = Array.isArray(prev.disabledTools)
        ? prev.disabledTools.filter((n) => typeof n === 'string' && validToolNames.has(n))
        : undefined
      return {
        ...b,
        enabled: prev.enabled,
        ...(disabledTools?.length ? { disabledTools } : {}),
      }
    })

    const externals = saved.filter(
      (s) => s.kind === 'external' && canPersistServer(s) && Array.isArray(s.tools),
    )
    const missingDefaults = defaultExternals.filter(
      (def) => !externals.some((e) => e.id === def.id),
    )
    return [...mergedBuiltins, ...missingDefaults, ...externals]
  } catch {
    return [...builtins, ...defaultExternals]
  }
}

export function saveMcpServers(servers: McpServerConfig[]) {
  try {
    localStorage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify(servers.filter(canPersistServer)))
  } catch {
    // ignore quota
  }
}

export function exportMcpServersJson(servers: McpServerConfig[]): string {
  const mcpServers: Record<string, { url: string; headers?: Record<string, string> }> = {}
  for (const s of servers) {
    if (s.kind !== 'external' || !s.url) continue
    const key = s.name.trim() || s.id
    const entry: { url: string; headers?: Record<string, string> } = { url: s.url }
    if (s.headers && Object.keys(s.headers).length > 0) {
      entry.headers = Object.fromEntries(
        Object.keys(s.headers).map((k) => [k, '<REDACTED>']),
      )
    }
    mcpServers[key] = entry
  }
  return JSON.stringify({ mcpServers }, null, 2)
}

// ============================================================================
// External MCP Client (JSON-RPC 2.0 Streamable HTTP + Session Management)
// ============================================================================

interface CachedMcpSession {
  sessionId?: string
  protocolVersion: string
  fingerprint: string
}

const sessionCache = new Map<string, CachedMcpSession>()
let rpcCounter = 1

class McpHttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'McpHttpError'
    this.status = status
  }
}

class McpRpcError extends Error {
  code?: number
  constructor(message: string, code?: number) {
    super(message)
    this.name = 'McpRpcError'
    this.code = code
  }
}

function sessionFingerprint(url: string, headers: Record<string, string> = {}): string {
  const sortedHeaders = Object.keys(headers)
    .sort()
    .map((k) => `${k}:${headers[k]}`)
    .join('|')
  return `${url}::${sortedHeaders}`
}

export function clearMcpSessionCache(serverId?: string) {
  if (serverId) {
    sessionCache.delete(serverId)
  } else {
    sessionCache.clear()
  }
}

function formatMcpError(err: unknown, url?: string): string {
  if (err instanceof McpHttpError) {
    if (err.status === 401 || err.status === 403) {
      return `MCP HTTP ${err.status} — Authentication failed. Check your Authorization or custom API headers.`
    }
    if (err.status === 404 || err.status === 405) {
      return `MCP HTTP ${err.status} — Endpoint did not accept Streamable HTTP POST. Verify the exact /mcp URL.`
    }
    return err.message
  }
  if (err instanceof TypeError) {
    return `Network or CORS error reaching ${url ?? 'MCP server'}. Ensure the server is running, allows this browser origin, and exposes Mcp-Session-Id via CORS.`
  }
  return err instanceof Error ? err.message : 'Unable to connect to MCP Server'
}

async function mcpJsonRpc(
  url: string,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
  sessionId?: string,
  signal?: AbortSignal,
  protocolVersion?: string,
): Promise<{ result: unknown; sessionId?: string }> {
  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...headers,
  }
  if (sessionId) {
    reqHeaders['mcp-session-id'] = sessionId
  }
  if (protocolVersion && method !== 'initialize') {
    reqHeaders['MCP-Protocol-Version'] = protocolVersion
  }

  const notification = method.startsWith('notifications/')
  const id = notification ? undefined : rpcCounter++
  const res = await fetch(url, {
    method: 'POST',
    headers: reqHeaders,
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params,
    }),
  })

  if (!res.ok) {
    throw new McpHttpError(res.status, `MCP HTTP ${res.status}`)
  }

  const nextSessionId = res.headers.get('mcp-session-id') ?? sessionId
  if (notification || res.status === 202 || res.status === 204) {
    return { result: undefined, sessionId: nextSessionId }
  }
  const contentType = res.headers.get('content-type') || ''

  if (contentType.includes('text/event-stream')) {
    if (!res.body) throw new Error('Empty MCP stream')
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        buffer += value ?? ''
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = done ? '' : events.pop() ?? ''
        for (const event of events) {
          const payload = event
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n')
          if (!payload || payload === '[DONE]') continue
          const data = JSON.parse(payload) as {
            id?: number
            result?: unknown
            error?: { message?: string; code?: number }
          }
          if (data.id !== id) continue
          if (data.error) throw new McpRpcError(data.error.message || 'MCP JSON-RPC error', data.error.code)
          if ('result' in data) return { result: data.result, sessionId: nextSessionId }
        }
        if (done) break
      }
    } finally {
      void reader.cancel().catch(() => {})
    }
    throw new Error('MCP SSE response contained no JSON-RPC result')
  }

  const data = (await res.json()) as {
    id?: number
    result?: unknown
    error?: { message?: string; code?: number }
  }
  if (data.id !== id) throw new Error('Mismatched MCP response ID')
  if (data.error) {
    throw new McpRpcError(data.error.message || 'MCP JSON-RPC error', data.error.code)
  }
  if (!('result' in data)) throw new Error('Missing MCP result')
  return { result: data.result, sessionId: nextSessionId }
}

async function initializeMcpSession(
  url: string,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
  cacheKey?: string,
): Promise<{
  sessionId?: string
  protocolVersion: string
  serverInfo?: { name?: string; version?: string }
  capabilities: McpCapabilities
  instructions?: string
}> {
  const init = await mcpJsonRpc(
    url,
    'initialize',
    {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'mde-agent', version: '2.0.0' },
    },
    headers,
    undefined,
    signal,
  )

  const initObj = (init.result ?? {}) as {
    protocolVersion?: string
    serverInfo?: { name?: string; version?: string }
    capabilities?: Record<string, unknown>
    instructions?: string
  }

  const negotiatedVersion =
    typeof initObj.protocolVersion === 'string' && initObj.protocolVersion.trim()
      ? initObj.protocolVersion.trim()
      : MCP_PROTOCOL_VERSION

  await mcpJsonRpc(
    url,
    'notifications/initialized',
    {},
    headers,
    init.sessionId,
    signal,
    negotiatedVersion,
  )

  if (cacheKey) {
    sessionCache.set(cacheKey, {
      sessionId: init.sessionId,
      protocolVersion: negotiatedVersion,
      fingerprint: sessionFingerprint(url, headers),
    })
  }

  const rawCaps = initObj.capabilities ?? {}
  const capabilities: McpCapabilities = {
    tools: rawCaps.tools !== undefined ? Boolean(rawCaps.tools) : true,
    resources: rawCaps.resources !== undefined ? Boolean(rawCaps.resources) : false,
    prompts: rawCaps.prompts !== undefined ? Boolean(rawCaps.prompts) : false,
    logging: rawCaps.logging !== undefined ? Boolean(rawCaps.logging) : false,
  }

  return {
    sessionId: init.sessionId,
    protocolVersion: negotiatedVersion,
    serverInfo: initObj.serverInfo,
    capabilities,
    instructions: typeof initObj.instructions === 'string' ? initObj.instructions : undefined,
  }
}

async function callExternalWithSession(
  server: Pick<McpServerConfig, 'id' | 'url' | 'headers'>,
  method: string,
  params: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<unknown> {
  if (!server.url) throw new Error('External MCP server URL is missing')
  const headers = server.headers ?? {}
  const cacheKey = server.id || undefined
  const fp = sessionFingerprint(server.url, headers)

  let cached = cacheKey ? sessionCache.get(cacheKey) : undefined
  if (cached && cached.fingerprint !== fp) {
    sessionCache.delete(cacheKey!)
    cached = undefined
  }

  if (!cached) {
    const init = await initializeMcpSession(server.url, headers, signal, cacheKey)
    cached = {
      sessionId: init.sessionId,
      protocolVersion: init.protocolVersion,
      fingerprint: fp,
    }
  }

  try {
    const res = await mcpJsonRpc(
      server.url,
      method,
      params,
      headers,
      cached.sessionId,
      signal,
      cached.protocolVersion,
    )
    if (cacheKey && res.sessionId && res.sessionId !== cached.sessionId) {
      sessionCache.set(cacheKey, { ...cached, sessionId: res.sessionId })
    }
    return res.result
  } catch (err) {
    // MCP Streamable HTTP: 404 indicates expired session -> re-initialize once
    if (cacheKey && err instanceof McpHttpError && err.status === 404) {
      sessionCache.delete(cacheKey)
      const init = await initializeMcpSession(server.url, headers, signal, cacheKey)
      const retried = await mcpJsonRpc(
        server.url,
        method,
        params,
        headers,
        init.sessionId,
        signal,
        init.protocolVersion,
      )
      return retried.result
    }
    throw err
  }
}

export async function terminateMcpSession(server: Pick<McpServerConfig, 'id' | 'url' | 'headers'>): Promise<void> {
  if (!server.id) return
  const cached = sessionCache.get(server.id)
  sessionCache.delete(server.id)
  if (!cached?.sessionId || !server.url) return
  try {
    await fetch(server.url, {
      method: 'DELETE',
      headers: {
        ...(server.headers ?? {}),
        'mcp-session-id': cached.sessionId,
        'MCP-Protocol-Version': cached.protocolVersion,
      },
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    // Best-effort cleanup; ignore servers that do not support DELETE or block CORS
  }
}

async function listPaginated<T>(
  url: string,
  method: string,
  field: string,
  headers: Record<string, string>,
  sessionId?: string,
  signal?: AbortSignal,
  protocolVersion?: string,
): Promise<T[]> {
  const items: T[] = []
  let cursor: string | undefined
  for (let page = 0; page < MAX_PAGINATION_PAGES; page++) {
    const params = cursor ? { cursor } : {}
    const res = await mcpJsonRpc(url, method, params, headers, sessionId, signal, protocolVersion)
    const obj = (res.result ?? {}) as Record<string, unknown>
    const batch = obj[field]
    if (Array.isArray(batch)) {
      items.push(...(batch as T[]))
    }
    const nextCursor = typeof obj.nextCursor === 'string' && obj.nextCursor ? obj.nextCursor : undefined
    if (!nextCursor || nextCursor === cursor) break
    cursor = nextCursor
  }
  return items
}

export async function discoverExternalMcpServer(
  url: string,
  headers: Record<string, string> = {},
  options?: { serverId?: string; signal?: AbortSignal },
): Promise<McpDiscoveryResult> {
  const started = Date.now()
  try {
    const init = await initializeMcpSession(url, headers, options?.signal, options?.serverId)

    let rawTools: Array<Record<string, unknown>> = []
    try {
      rawTools = await listPaginated<Record<string, unknown>>(
        url,
        'tools/list',
        'tools',
        headers,
        init.sessionId,
        options?.signal,
        init.protocolVersion,
      )
    } catch (err) {
      if (!(err instanceof McpRpcError && err.code === -32601)) throw err
    }

    const tools: McpToolSchema[] = rawTools.map((t) => ({
      name: String(t.name ?? 'unnamed_tool'),
      title: typeof t.title === 'string' ? t.title : undefined,
      description: String(t.description ?? ''),
      inputSchema: (t.inputSchema as McpToolSchema['inputSchema']) ?? {
        type: 'object',
        properties: {},
      },
      annotations:
        t.annotations && typeof t.annotations === 'object'
          ? (t.annotations as McpToolAnnotations)
          : undefined,
    }))

    let resources: McpResourceSchema[] = []
    if (init.capabilities.resources) {
      try {
        const rawResources = await listPaginated<Record<string, unknown>>(
          url,
          'resources/list',
          'resources',
          headers,
          init.sessionId,
          options?.signal,
          init.protocolVersion,
        )
        resources = rawResources.map((r) => ({
          uri: String(r.uri ?? ''),
          name: String(r.name ?? r.uri ?? 'resource'),
          title: typeof r.title === 'string' ? r.title : undefined,
          description: typeof r.description === 'string' ? r.description : undefined,
          mimeType: typeof r.mimeType === 'string' ? r.mimeType : undefined,
          size: typeof r.size === 'number' ? r.size : undefined,
        }))
      } catch {
        // Optional primitive; ignore if unsupported
      }
    }

    let prompts: McpPromptSchema[] = []
    if (init.capabilities.prompts) {
      try {
        const rawPrompts = await listPaginated<Record<string, unknown>>(
          url,
          'prompts/list',
          'prompts',
          headers,
          init.sessionId,
          options?.signal,
          init.protocolVersion,
        )
        prompts = rawPrompts.map((p) => ({
          name: String(p.name ?? 'prompt'),
          title: typeof p.title === 'string' ? p.title : undefined,
          description: typeof p.description === 'string' ? p.description : undefined,
          arguments: Array.isArray(p.arguments)
            ? (p.arguments as McpPromptArgument[])
            : undefined,
        }))
      } catch {
        // Optional primitive; ignore if unsupported
      }
    }

    return {
      ok: true,
      tools,
      resources,
      prompts,
      serverInfo: init.serverInfo,
      protocolVersion: init.protocolVersion,
      capabilities: init.capabilities,
      instructions: init.instructions,
      latencyMs: Date.now() - started,
    }
  } catch (err) {
    return {
      ok: false,
      tools: [],
      resources: [],
      prompts: [],
      latencyMs: Date.now() - started,
      error: formatMcpError(err, url),
    }
  }
}

export async function pingExternalMcpServer(
  server: McpServerConfig,
  signal?: AbortSignal,
): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = Date.now()
  if (server.kind === 'builtin') {
    return { ok: true, latencyMs: 1 }
  }
  try {
    await callExternalWithSession(server, 'ping', {}, signal)
    return { ok: true, latencyMs: Date.now() - started }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: formatMcpError(err, server.url),
    }
  }
}

export function parseMcpServersJsonDetailed(jsonText: string): ParsedMcpConfigResult {
  const parsed = JSON.parse(jsonText) as {
    mcpServers?: Record<
      string,
      { url?: string; serverUrl?: string; headers?: Record<string, string>; command?: string; type?: string }
    >
  }
  const map =
    parsed.mcpServers ??
    (parsed as Record<
      string,
      { url?: string; serverUrl?: string; headers?: Record<string, string>; command?: string; type?: string }
    >)

  const entries: ParsedMcpConfigEntry[] = []
  const skippedStdio: string[] = []
  const invalid: string[] = []

  for (const [name, cfg] of Object.entries(map)) {
    if (!cfg || typeof cfg !== 'object') {
      invalid.push(name)
      continue
    }
    const url = cfg.url || cfg.serverUrl
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      entries.push({ name, url, headers: cfg.headers })
    } else if (typeof cfg.command === 'string' || cfg.type === 'stdio') {
      skippedStdio.push(name)
    } else {
      invalid.push(name)
    }
  }

  return { entries, skippedStdio, invalid }
}

export function parseMcpServersJson(jsonText: string): ParsedMcpConfigEntry[] {
  return parseMcpServersJsonDetailed(jsonText).entries
}

// ============================================================================
// Unified MCP Resource & Prompt Executors (Built-in + External)
// ============================================================================

export async function readMcpResource(
  server: McpServerConfig,
  uri: string,
  ctx: McpRuntimeContext = {},
  signal?: AbortSignal,
): Promise<McpResourceReadResult> {
  const started = Date.now()
  try {
    signal?.throwIfAborted()
    if (server.kind === 'builtin') {
      if (uri === 'mde://workspace/active-artifact') {
        const artifact = ctx.activeArtifact
        return {
          ok: true,
          uri,
          mimeType: 'text/markdown',
          content: artifact
            ? `<!-- ${artifact.filename} (${artifact.category}) -->\n${artifact.markdown}`
            : 'No active artifact open in workspace.',
          durationMs: Date.now() - started,
        }
      }
      if (uri === 'mde://workspace/sessions') {
        const summary = (ctx.sessions ?? []).map((s) => ({
          id: s.id,
          title: s.title,
          mode: s.mode,
          artifacts: s.artifacts.map((a) => ({ filename: a.filename, title: a.title, category: a.category })),
        }))
        return {
          ok: true,
          uri,
          mimeType: 'application/json',
          content: JSON.stringify(summary, null, 2),
          durationMs: Date.now() - started,
        }
      }
      if (uri === 'mde://memory/facts') {
        return {
          ok: true,
          uri,
          mimeType: 'application/json',
          content: JSON.stringify(loadMemoryFacts(), null, 2),
          durationMs: Date.now() - started,
        }
      }
      throw new Error(`Unknown built-in resource URI: ${uri}`)
    }

    const result = (await callExternalWithSession(server, 'resources/read', { uri }, signal)) as {
      contents?: Array<{ uri?: string; mimeType?: string; text?: string; blob?: string }>
    }
    const items = Array.isArray(result?.contents) ? result.contents : []
    const text = items
      .map((item) =>
        typeof item.text === 'string'
          ? item.text
          : item.blob
            ? `[Binary resource: ${item.mimeType ?? 'application/octet-stream'}, ${item.blob.length} base64 chars]`
            : JSON.stringify(item),
      )
      .join('\n\n')

    return {
      ok: true,
      uri,
      mimeType: items[0]?.mimeType,
      content: text || '(empty resource)',
      durationMs: Date.now() - started,
    }
  } catch (err) {
    signal?.throwIfAborted()
    return {
      ok: false,
      uri,
      content: formatMcpError(err, server.url),
      durationMs: Date.now() - started,
    }
  }
}

export async function getMcpPrompt(
  server: McpServerConfig,
  promptName: string,
  args: Record<string, string> = {},
  ctx: McpRuntimeContext = {},
  signal?: AbortSignal,
): Promise<McpPromptGetResult> {
  const started = Date.now()
  try {
    signal?.throwIfAborted()
    if (server.kind === 'builtin') {
      let text = ''
      if (server.id === 'mde-studio-mcp' && promptName === 'audit_document') {
        const focus = args.focus?.trim()
        const title = ctx.activeArtifact?.title ? ` ("${ctx.activeArtifact.title}")` : ''
        text = `Validate and inspect the active MDE document${title} using mde_validate and mde_inspect_document.${focus ? ` Focus especially on: ${focus}.` : ''} List any directive errors, structural improvements, and suggest concrete fixes.`
      } else if (server.id === 'mde-studio-mcp' && promptName === 'convert_to_slides') {
        const audience = args.audience?.trim() || 'executives'
        const slides = args.slides?.trim() || '6'
        text = `Convert the active workspace document into a concise ${slides}-slide MDE presentation tailored for ${audience}. Include a cover slide, key metrics, visual charts where relevant, and speaker notes.`
      } else if (server.id === 'data-analytics-mcp' && promptName === 'executive_kpi_dashboard') {
        const topic = args.topic?.trim() || 'Quarterly Business Performance'
        const metrics = args.metrics?.trim()
        text = `Create an executive MDE dashboard for "${topic}". Use data-analytics-mcp tools to compute deterministic KPIs, growth rates, and validated chart blocks.${metrics ? ` Source metrics: ${metrics}` : ''}`
      } else {
        throw new Error(`Unknown built-in prompt: ${server.id}::${promptName}`)
      }
      return {
        ok: true,
        name: promptName,
        messages: [{ role: 'user', text }],
        combinedText: text,
        durationMs: Date.now() - started,
      }
    }

    const result = (await callExternalWithSession(
      server,
      'prompts/get',
      { name: promptName, arguments: args },
      signal,
    )) as {
      description?: string
      messages?: Array<{
        role?: string
        content?: { type?: string; text?: string; resource?: { uri?: string; text?: string } } | string
      }>
    }

    const messages: McpPromptMessage[] = (result?.messages ?? []).map((m) => {
      const role = m.role || 'user'
      if (typeof m.content === 'string') return { role, text: m.content }
      if (m.content?.type === 'text' && typeof m.content.text === 'string') {
        return { role, text: m.content.text }
      }
      if (m.content?.type === 'resource' && m.content.resource) {
        return {
          role,
          text: m.content.resource.text ?? `[Resource: ${m.content.resource.uri ?? 'unknown'}]`,
        }
      }
      return { role, text: JSON.stringify(m.content ?? '') }
    })

    const combinedText = messages.map((m) => m.text).filter(Boolean).join('\n\n')
    return {
      ok: true,
      name: promptName,
      description: result?.description,
      messages,
      combinedText,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    signal?.throwIfAborted()
    return {
      ok: false,
      name: promptName,
      messages: [],
      combinedText: formatMcpError(err, server.url),
      durationMs: Date.now() - started,
    }
  }
}

// ============================================================================
// Unified MCP Tool Executor (Built-in + External)
// ============================================================================

async function executeBuiltinTool(
  serverId: string,
  toolName: string,
  args: Record<string, unknown>,
  ctx: McpRuntimeContext,
  signal?: AbortSignal,
): Promise<{ content: string; data?: unknown }> {
  if (serverId === 'mde-studio-mcp') {
    const md =
      typeof args.markdown === 'string' && args.markdown.trim()
        ? args.markdown
        : ctx.activeArtifact?.markdown ?? ''

    if (toolName === 'mde_validate' || toolName === 'mde_compile_email') {
      const { runDocumentTool } = await import('./documentTools.ts')
      return runDocumentTool(toolName, md, ctx.theme ?? 'light')
    }

    if (toolName === 'mde_inspect_document') {
      const headings = md
        .split('\n')
        .filter((l) => /^#{1,3}\s+/.test(l))
        .map((l) => l.replace(/^#+\s+/, '').trim())
      const charts = (md.match(/```chart/g) ?? []).length
      const mermaid = (md.match(/```mermaid/g) ?? []).length
      const tasksTotal = (md.match(/^\s*[-*+]\s+\[[ xX]\]/gm) ?? []).length
      const tasksDone = (md.match(/^\s*[-*+]\s+\[[xX]\]/gm) ?? []).length
      const hasDashboard = /:{3,}\s+dashboard\b/.test(md)
      const hasSlides = /:{3,}\s+presentation\b/.test(md)
      const info = {
        headingsCount: headings.length,
        headings: headings.slice(0, 12),
        charts,
        mermaid,
        hasDashboard,
        hasSlides,
        tasks: `${tasksDone}/${tasksTotal}`,
        chars: md.length,
      }
      return {
        data: info,
        content: JSON.stringify(info, null, 2),
      }
    }

    if (toolName === 'mde_read_source') {
      const filename = args.filename
      const offset = args.offset ?? 0
      if (filename !== undefined && typeof filename !== 'string') throw new Error('Filename must be text.')
      if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
        throw new Error('Offset must be a nonnegative integer.')
      }
      if (args.query !== undefined && (typeof args.query !== 'string' || !args.query.trim() || args.query.length > 256)) {
        throw new Error('Query must contain 1 to 256 characters.')
      }
      const matches = filename === undefined ? [] : ctx.attachments?.filter(file => file.name === filename && !file.image) ?? []
      if (matches.length > 1) throw new Error('Multiple text attachments have this filename.')
      const source = filename === undefined ? ctx.activeArtifact?.markdown : matches[0]?.content
      if (source === undefined) throw new Error(filename === undefined ? 'No active document.' : 'Text attachment not found.')
      if (offset > source.length) throw new Error('Offset is beyond the end of the source.')
      const name = filename ?? ctx.activeArtifact?.filename
      let data
      if (typeof args.query === 'string') {
        const literal = args.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const pattern = new RegExp(literal, 'giu')
        const passages = []
        pattern.lastIndex = offset
        let match
        while (passages.length < 5 && (match = pattern.exec(source))) {
          const start = Math.max(0, match.index - 150)
          passages.push({ offset: match.index, start, text: source.slice(start, pattern.lastIndex + 200) })
        }
        data = { filename: name, length: source.length, passages,
          nextOffset: passages.length === 5 && pattern.lastIndex < source.length ? pattern.lastIndex : null }
      } else {
        let end = Math.min(offset + 3600, source.length)
        if (/[\uDC00-\uDFFF]/.test(source.charAt(end))) end--
        data = { filename: name, length: source.length, offset, text: source.slice(offset, end),
          nextOffset: end < source.length ? end : null }
      }
      return { data, content: JSON.stringify(data) }
    }

    if (toolName === 'mde_patch_artifact') {
      if (!ctx.activeArtifact?.markdown) {
        throw new Error('No active artifact open to patch. Output a full <artifact> block instead.')
      }

      const ops: Array<{ find: string; replace: string }> = []
      const append = (item: unknown) => {
        const op = item as { find?: unknown; replace?: unknown } | null
        if (!op || typeof op.find !== 'string' || !op.find ||
            (op.replace !== undefined && typeof op.replace !== 'string')) {
          throw new Error('Each edit requires nonempty "find" text and an optional string "replace".')
        }
        ops.push({ find: op.find, replace: op.replace ?? '' })
      }
      if (args.find !== undefined) append(args)
      if (args.edits !== undefined && args.editsJson !== undefined) {
        throw new Error('Provide edits or editsJson once.')
      }
      const edits = args.editsJson !== undefined ? JSON.parse(String(args.editsJson)) : args.edits
      if (edits !== undefined) {
        if (!Array.isArray(edits)) throw new Error('Edits must be an array of {find, replace} objects.')
        edits.forEach(append)
      }
      if (!ops.length) throw new Error('Provide at least one edit.')

      const original = ctx.activeArtifact.markdown
      let updated = original
      for (const [index, op] of ops.entries()) {
        const first = updated.indexOf(op.find)
        const problem = first < 0 ? 'was not found' : first !== updated.lastIndexOf(op.find) ? 'matches multiple locations' : ''
        if (problem) {
          throw new Error(`Edit ${index + 1} ${problem}. No edits applied. Use an exact, unique excerpt from the source.`)
        }
        updated = updated.slice(0, first) + op.replace + updated.slice(first + op.find.length)
      }
      ctx.onUpdateActiveArtifact?.(updated)
      return {
        data: { applied: ops.length, skipped: 0, charsBefore: original.length, charsAfter: updated.length },
        content: `Staged ${ops.length} edit(s) for ${ctx.activeArtifact.filename} (${original.length} → ${updated.length} chars).`,
      }
    }
  }

  if (serverId === 'data-analytics-mcp') {
    if (toolName === 'calculate_financial_metrics') {
      const investment = Number(args.investment) || 0
      const returnAmount = Number(args.returnAmount) || 0
      const years = Number(args.years) || 1
      const netGain = returnAmount - investment
      const roiPct = investment > 0 ? Number(((netGain / investment) * 100).toFixed(2)) : 0
      const paybackMonths =
        returnAmount > 0 ? Number(((investment / returnAmount) * 12).toFixed(1)) : 0
      const cagrPct =
        investment > 0 && returnAmount > 0 && years > 0
          ? Number(((Math.pow(returnAmount / investment, 1 / years) - 1) * 100).toFixed(2))
          : 0
      const data = { investment, returnAmount, netGain, roiPct, paybackMonths, cagrPct }
      return {
        data,
        content: `Financial Analysis:\nNet Gain: ${netGain.toLocaleString()}\nROI: ${roiPct}%\nPayback Period: ${paybackMonths} months${years > 1 ? `\nCAGR (${years}y): ${cagrPct}%` : ''}`,
      }
    }

    const labelsInput = String(args.labels ?? '').split(',').map(label => label.trim())
    const values: number[] = []
    const labels: string[] = []
    String(args.values ?? '').split(',').forEach((raw, index) => {
      if (!raw.trim() || !Number.isFinite(Number(raw))) return
      values.push(Number(raw))
      labels.push(labelsInput[index] || `Item ${index + 1}`)
    })
    if (toolName === 'analyze_dataset') {
      const nums = values
      if (nums.length === 0) {
        return { content: 'No valid numeric values provided.' }
      }
      const stats = numericStats()
      for (const value of nums) collectNumber(stats, value)
      const { count, sum, min, max } = stats
      if (!Number.isFinite(sum)) throw new Error('The sum exceeds the numeric range.')
      const avg = Number((sum / count).toFixed(2))
      const growthPct =
        nums.length >= 2 && nums[0] !== 0
          ? Number((((nums[nums.length - 1] - nums[0]) / Math.abs(nums[0])) * 100).toFixed(2))
          : 0
      const data = { count, sum, avg, min, max, growthPct, labels: labelsInput.some(Boolean) ? labels : [] }
      return {
        data,
        content: JSON.stringify(data, null, 2),
      }
    }

    if (toolName === 'generate_chart_block') {
      const type = String(args.type || 'bar')
      const title = String(args.title || 'Data Chart')
      if (!values.length) throw new Error('No valid numeric values provided.')

      const spec =
        type === 'donut'
          ? { type: 'donut', title, labels, values }
          : type === 'gauge'
            ? { type: 'gauge', value: values[0] ?? 75, min: 0, max: 100, target: 80 }
            : {
                type,
                title,
                labels,
                series: [{ name: title, values }],
              }
      return {
        data: spec,
        content: '```chart\n' + JSON.stringify(spec, null, 2) + '\n```',
      }
    }
  }

  if (serverId === 'workspace-memory-mcp') {
    if (toolName === 'memory_save_fact') {
      const fact = upsertMemoryFact(String(args.key ?? 'note'), String(args.value ?? ''))
      if (!loadMemoryFacts().some(saved => saved.id === fact.id && saved.value === fact.value)) {
        throw new Error('Could not save Workspace Memory. Check browser storage or run locally without the worker.')
      }
      return {
        data: fact,
        content: `Saved to Workspace Memory: "${fact.key}" = "${fact.value}"`,
      }
    }
    if (toolName === 'memory_recall') {
      const facts = recallMemoryFacts(String(args.query ?? ''))
      return {
        data: facts,
        content:
          facts.length === 0
            ? 'No saved facts in Workspace Memory yet.'
            : facts.map((f) => `- ${f.key}: ${f.value}`).join('\n'),
      }
    }
    if (toolName === 'memory_delete_fact') {
      const key = String(args.key ?? '').trim()
      if (!key) throw new Error('Memory key is required.')
      const { removed } = removeMemoryFactByKey(key)
      return {
        data: { key, removed },
        content: removed
          ? `Removed "${key}" from Workspace Memory.`
          : `No memory fact found with key "${key}".`,
      }
    }
    if (toolName === 'workspace_search_artifacts') {
      const q = String(args.query ?? '').toLowerCase()
      const matches: Array<{ sessionTitle: string; filename: string; title: string }> = []
      for (const s of ctx.sessions ?? []) {
        for (const a of s.artifacts) {
          if (
            a.title.toLowerCase().includes(q) ||
            a.filename.toLowerCase().includes(q) ||
            a.markdown.toLowerCase().includes(q)
          ) {
            matches.push({ sessionTitle: s.title, filename: a.filename, title: a.title })
          }
        }
      }
      return {
        data: matches,
        content:
          matches.length === 0
            ? `No workspace artifacts matched "${q}".`
            : matches.map((m) => `- ${m.filename} (${m.title})`).join('\n'),
      }
    }
  }

  if (serverId === 'web-fetch-mcp' && toolName === 'fetch_public_url') {
    const targetUrl = String(args.url ?? '').trim()
    if (!/^https?:\/\//i.test(targetUrl)) {
      throw new Error('URL must start with http:// or https://')
    }
    const maxChars = Math.min(12000, Math.max(200, Number(args.maxChars) || 4000))
    const fetchSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000)
    const res = await fetch(targetUrl, { signal: fetchSignal, credentials: 'omit' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const mimeType = res.headers.get('content-type') ?? ''
    if (mimeType && !/^(?:text\/|application\/(?:[\w.+-]*\+)?(?:json|xml)(?:[;\s]|$))/i.test(mimeType)) {
      await res.body?.cancel().catch(() => {})
      throw new Error(`Direct HTTP fallback supports text responses. Received ${mimeType}.`)
    }
    if (!res.body) throw new Error('The HTTP response did not contain a body.')
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    let complete = false
    try {
      while (text.length <= maxChars) {
        const chunk = await reader.read()
        if (chunk.done) {
          text += decoder.decode()
          complete = true
          break
        }
        text += decoder.decode(chunk.value.subarray(0, (maxChars + 1) * 4), { stream: true })
      }
    } finally {
      if (!complete) await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    const truncated = text.length > maxChars
    return {
      content: truncated ? `${text.slice(0, maxChars)}\n\n[Truncated at ${maxChars} characters]` : text,
      data: { url: res.url || targetUrl, length: complete ? text.length : undefined, truncated },
    }
  }

  throw new Error(`Unknown built-in MCP tool: ${serverId}::${toolName}`)
}

function formatMcpCallContent(result: unknown): string {
  const obj = result as {
    content?: Array<{
      type?: string
      text?: string
      mimeType?: string
      uri?: string
      name?: string
      resource?: { uri?: string; text?: string; mimeType?: string }
    }>
    structuredContent?: unknown
  }

  const parts: string[] = []
  if (Array.isArray(obj?.content)) {
    for (const c of obj.content) {
      if (typeof c?.text === 'string') {
        parts.push(c.text)
      } else if (c?.type === 'image') {
        parts.push(`[Image: ${c.mimeType ?? 'image/*'}]`)
      } else if (c?.type === 'audio') {
        parts.push(`[Audio: ${c.mimeType ?? 'audio/*'}]`)
      } else if (c?.type === 'resource' && c.resource) {
        parts.push(
          c.resource.text ?? `[Resource: ${c.resource.uri ?? 'unknown'} (${c.resource.mimeType ?? 'binary'})]`,
        )
      } else if (c?.type === 'resource_link') {
        parts.push(`[Resource Link: ${c.name ?? c.uri ?? 'link'} (${c.uri ?? ''})]`)
      } else {
        parts.push(JSON.stringify(c))
      }
    }
  }

  if (obj?.structuredContent !== undefined && parts.length === 0) {
    parts.push(JSON.stringify(obj.structuredContent, null, 2))
  }

  return parts.length > 0 ? parts.join('\n') : JSON.stringify(result, null, 2)
}

export async function executeMcpTool(
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  ctx: McpRuntimeContext = {},
  signal?: AbortSignal,
): Promise<McpCallResult> {
  const started = Date.now()
  try {
    signal?.throwIfAborted()
    if (server.enabled === false || server.disabledTools?.includes(toolName)) {
      throw new Error(`Tool is disabled: ${toolName}`)
    }
    if (server.kind === 'builtin') {
      const res = await executeBuiltinTool(server.id, toolName, args, ctx, signal)
      return {
        ok: true,
        serverId: server.id,
        serverName: server.name,
        toolName,
        content: res.content,
        data: res.data,
        durationMs: Date.now() - started,
      }
    }

    const connection = isWorkspaceBrowserMcp(server) && ctx.browserSessionKey
      ? { ...server, id: `${server.id}:${ctx.browserSessionKey}` } : server
    const calledResult = await callExternalWithSession(
      connection,
      'tools/call',
      { name: toolName, arguments: args },
      signal,
    )

    const contentText = formatMcpCallContent(calledResult)

    return {
      ok: !(calledResult as { isError?: boolean })?.isError,
      serverId: server.id,
      serverName: server.name,
      toolName,
      content: contentText,
      data: calledResult,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    signal?.throwIfAborted()
    return {
      ok: false,
      serverId: server.id,
      serverName: server.name,
      toolName,
      content: formatMcpError(err, server.url),
      durationMs: Date.now() - started,
    }
  }
}

export function getActiveMcpTools(
  servers: McpServerConfig[],
): Array<{ server: McpServerConfig; tool: McpToolSchema; qualifiedName: string }> {
  const list: Array<{ server: McpServerConfig; tool: McpToolSchema; qualifiedName: string }> = []
  const usedNames = new Set<string>()

  for (const server of servers) {
    if (!server.enabled || server.status !== 'connected') continue
    const disabled = new Set(server.disabledTools ?? [])
    for (const tool of server.tools) {
      if (disabled.has(tool.name)) continue
      const safeServer = server.id.replace(/[^a-zA-Z0-9_]/g, '_')
      const safeTool = tool.name.replace(/[^a-zA-Z0-9_]/g, '_')
      let qualifiedName = `${safeServer}__${safeTool}`.slice(0, 64)
      if (usedNames.has(qualifiedName)) {
        let suffix = 2
        while (usedNames.has(`${qualifiedName.slice(0, 64 - String(suffix).length - 1)}_${suffix}`)) {
          suffix++
        }
        qualifiedName = `${qualifiedName.slice(0, 64 - String(suffix).length - 1)}_${suffix}`
      }
      usedNames.add(qualifiedName)
      list.push({
        server,
        tool,
        qualifiedName,
      })
    }
  }
  return list
}
