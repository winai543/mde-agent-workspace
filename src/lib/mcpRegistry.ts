import type {
  AgentMemoryFact,
  Artifact,
  McpServerConfig,
  McpToolSchema,
  MdeTheme,
  TaskSession,
} from '../types'


const MCP_SERVERS_STORAGE_KEY = 'mde-agent-mcp-servers-v1'
const MEMORY_STORAGE_KEY = 'mde-agent-memory-v1'

export interface McpRuntimeContext {
  activeArtifact?: Artifact | null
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

// ============================================================================
// Persistent Workspace Memory
// ============================================================================

export function loadMemoryFacts(): AgentMemoryFact[] {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY)
    const facts = raw ? JSON.parse(raw) : []
    return Array.isArray(facts)
      ? facts.filter(f => typeof f?.key === 'string' && typeof f.value === 'string')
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
        'Validate MDE directives, compile responsive MJML emails, and inspect document structure & checklists.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      addedAt: 0,
      tools: [
        {
          name: 'mde_validate',
          description:
            'Validate MDE Markdown source against registered MDE & MDE UI directive schemas and return structured diagnostics.',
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
      addedAt: 0,
      tools: [
        {
          name: 'calculate_financial_metrics',
          description:
            'Deterministically compute ROI %, annual savings, payback period (months), net gain, or CAGR from numeric inputs.',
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
    },
    {
      id: 'workspace-memory-mcp',
      name: 'Workspace Memory & Search',
      description:
        'Persist user/org facts across sessions and search past workspace artifacts by keyword.',
      kind: 'builtin',
      enabled: true,
      status: 'connected',
      addedAt: 0,
      tools: [
        {
          name: 'memory_save_fact',
          description:
            'Save a persistent fact or preference into Workspace Memory so the agent remembers it in future sessions.',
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
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Optional keyword to filter recalled facts' },
            },
          },
        },
        {
          name: 'workspace_search_artifacts',
          description: 'Search across all past session artifacts by keyword and return matching filenames and snippets.',
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Keyword to search in past workspace artifacts' },
            },
            required: ['query'],
          },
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
      addedAt: 0,
      tools: [
        {
          name: 'fetch_public_url',
          description:
            'Fetch text, JSON, or Markdown content from a public HTTPS URL (subject to browser CORS policy).',
          inputSchema: {
            type: 'object',
            properties: {
              url: { type: 'string', description: 'Public https:// URL to fetch' },
            },
            required: ['url'],
          },
        },
      ],
    },
  ]
}

function canPersistServer(server: McpServerConfig) {
  return server.kind === 'builtin' || (!Object.keys(server.headers ?? {}).length &&
    !/[?#@]/.test(server.url ?? ''))
}

export function loadMcpServers(): McpServerConfig[] {
  const builtins = getBuiltinMcpServers()
  try {
    const raw = localStorage.getItem(MCP_SERVERS_STORAGE_KEY)
    if (!raw) return builtins
    const saved = JSON.parse(raw) as McpServerConfig[]
    const savedMap = new Map(saved.map((s) => [s.id, s]))

    const mergedBuiltins = builtins.map((b) => {
      const prev = savedMap.get(b.id)
      return prev ? { ...b, enabled: prev.enabled } : b
    })

    const externals = saved.filter((s) => s.kind === 'external' && canPersistServer(s) && Array.isArray(s.tools))
    return [...mergedBuiltins, ...externals]
  } catch {
    return builtins
  }
}

export function saveMcpServers(servers: McpServerConfig[]) {
  try {
    localStorage.setItem(MCP_SERVERS_STORAGE_KEY, JSON.stringify(servers.filter(canPersistServer)))
  } catch {
    // ignore quota
  }
}

// ============================================================================
// External MCP Client (JSON-RPC 2.0 Streamable HTTP)
// ============================================================================

let rpcCounter = 1

async function mcpJsonRpc(
  url: string,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
  sessionId?: string,
  signal?: AbortSignal,
): Promise<{ result: unknown; sessionId?: string }> {
  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...headers,
  }
  if (sessionId) {
    reqHeaders['mcp-session-id'] = sessionId
  }

  const notification = method === 'notifications/initialized'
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
    throw new Error(`MCP HTTP ${res.status}`)
  }

  const nextSessionId = res.headers.get('mcp-session-id') ?? sessionId
  if (notification) return { result: undefined, sessionId: nextSessionId }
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
          const payload = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart()).join('\n')
          if (!payload || payload === '[DONE]') continue
          const data = JSON.parse(payload)
          if (data.id !== id) continue
          if (data.error) throw new Error(data.error.message || 'MCP JSON-RPC error')
          if ('result' in data) return { result: data.result, sessionId: nextSessionId }
        }
        if (done) break
      }
    } finally {
      void reader.cancel().catch(() => {})
    }
    throw new Error('MCP SSE response contained no JSON-RPC result')
  }

  const data = (await res.json()) as { id?: number; result?: unknown; error?: { message?: string } }
  if (data.id !== id) throw new Error('Mismatched MCP response ID')
  if (data.error) {
    throw new Error(data.error.message || 'MCP JSON-RPC error')
  }
  if (!('result' in data)) throw new Error('Missing MCP result')
  return { result: data.result, sessionId: nextSessionId }
}

export async function discoverExternalMcpServer(
  url: string,
  headers: Record<string, string> = {},
): Promise<{
  ok: boolean
  tools: McpToolSchema[]
  serverInfo?: { name?: string; version?: string }
  error?: string
}> {
  try {
    const init = await mcpJsonRpc(
      url,
      'initialize',
      {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'mde-agent', version: '2.0.0' },
      },
      headers,
    )

    await mcpJsonRpc(url, 'notifications/initialized', {}, headers, init.sessionId)
    const listed = await mcpJsonRpc(url, 'tools/list', {}, headers, init.sessionId)
    const rawTools =
      (listed.result as { tools?: Array<Record<string, unknown>> })?.tools ?? []

    const tools: McpToolSchema[] = rawTools.map((t) => ({
      name: String(t.name ?? 'unnamed_tool'),
      description: String(t.description ?? ''),
      inputSchema: (t.inputSchema as McpToolSchema['inputSchema']) ?? {
        type: 'object',
        properties: {},
      },
    }))

    const serverInfo = (init.result as { serverInfo?: { name?: string; version?: string } })?.serverInfo
    return { ok: true, tools, serverInfo }
  } catch (err) {
    return {
      ok: false,
      tools: [],
      error: err instanceof Error ? err.message : 'Unable to connect to MCP Server',
    }
  }
}

export function parseMcpServersJson(
  jsonText: string,
): Array<{ name: string; url: string; headers?: Record<string, string> }> {
  const parsed = JSON.parse(jsonText) as {
    mcpServers?: Record<
      string,
      { url?: string; serverUrl?: string; headers?: Record<string, string> }
    >
  }
  const map = parsed.mcpServers ?? (parsed as Record<string, { url?: string; serverUrl?: string; headers?: Record<string, string> }>)
  const entries: Array<{ name: string; url: string; headers?: Record<string, string> }> = []
  for (const [name, cfg] of Object.entries(map)) {
    const url = cfg?.url || cfg?.serverUrl
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      entries.push({ name, url, headers: cfg.headers })
    }
  }
  return entries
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
    const md = typeof args.markdown === 'string' && args.markdown.trim()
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

    if (toolName === 'analyze_dataset') {
      const nums = String(args.values ?? '')
        .split(',')
        .filter(v => v.trim() !== '')
        .map(Number)
        .filter((n) => Number.isFinite(n))
      const labels = String(args.labels ?? '')
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean)
      if (nums.length === 0) {
        return { content: 'No valid numeric values provided.' }
      }
      const sum = nums.reduce((a, b) => a + b, 0)
      const avg = Number((sum / nums.length).toFixed(2))
      const min = Math.min(...nums)
      const max = Math.max(...nums)
      const growthPct =
        nums.length >= 2 && nums[0] !== 0
          ? Number((((nums[nums.length - 1] - nums[0]) / Math.abs(nums[0])) * 100).toFixed(2))
          : 0
      const data = { count: nums.length, sum, avg, min, max, growthPct, labels }
      return {
        data,
        content: JSON.stringify(data, null, 2),
      }
    }

    if (toolName === 'generate_chart_block') {
      const type = String(args.type || 'bar')
      const title = String(args.title || 'Data Chart')
      const values = String(args.values ?? '')
        .split(',')
        .filter(v => v.trim() !== '')
        .map(Number)
        .filter((n) => Number.isFinite(n))
      const labels = String(args.labels ?? '')
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean)
      if (!values.length) throw new Error('No valid numeric values provided.')
      const finalLabels =
        labels.length === values.length
          ? labels
          : values.map((_, i) => `Item ${i + 1}`)

      const spec =
        type === 'donut'
          ? { type: 'donut', title, labels: finalLabels, values }
          : type === 'gauge'
            ? { type: 'gauge', value: values[0] ?? 75, min: 0, max: 100, target: 80 }
            : {
                type,
                title,
                labels: finalLabels,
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
    const res = await fetch(targetUrl, { signal, credentials: 'omit' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    return {
      content: text.slice(0, 4000),
      data: { url: targetUrl, length: text.length },
    }
  }

  throw new Error(`Unknown built-in MCP tool: ${serverId}::${toolName}`)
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

    if (!server.url) {
      throw new Error('External MCP server URL is missing')
    }

    const init = await mcpJsonRpc(
      server.url,
      'initialize',
      {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'mde-agent', version: '2.0.0' },
      },
      server.headers ?? {},
      undefined,
      signal,
    )

    await mcpJsonRpc(server.url, 'notifications/initialized', {}, server.headers, init.sessionId, signal)
    const called = await mcpJsonRpc(
      server.url,
      'tools/call',
      { name: toolName, arguments: args },
      server.headers ?? {},
      init.sessionId,
      signal,
    )

    const rawContent = (called.result as { content?: Array<{ type?: string; text?: string }> })?.content
    const contentText = Array.isArray(rawContent)
      ? rawContent.map((c) => c.text ?? JSON.stringify(c)).join('\n')
      : JSON.stringify(called.result, null, 2)

    return {
      ok: !(called.result as { isError?: boolean })?.isError,
      serverId: server.id,
      serverName: server.name,
      toolName,
      content: contentText,
      data: called.result,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    signal?.throwIfAborted()
    return {
      ok: false,
      serverId: server.id,
      serverName: server.name,
      toolName,
      content: err instanceof Error ? err.message : 'MCP tool execution failed',
      durationMs: Date.now() - started,
    }
  }
}

export function getActiveMcpTools(
  servers: McpServerConfig[],
): Array<{ server: McpServerConfig; tool: McpToolSchema; qualifiedName: string }> {
  const list: Array<{ server: McpServerConfig; tool: McpToolSchema; qualifiedName: string }> = []
  for (const server of servers) {
    if (!server.enabled || server.status !== 'connected') continue
    for (const tool of server.tools) {
      const safeServer = server.id.replace(/[^a-zA-Z0-9_]/g, '_')
      const safeTool = tool.name.replace(/[^a-zA-Z0-9_]/g, '_')
      list.push({
        server,
        tool,
        qualifiedName: `${safeServer}__${safeTool}`.slice(0, 64),
      })
    }
  }
  return list
}
