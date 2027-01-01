import { ModalDialog } from './ModalDialog'
import { useEffect, useMemo, useState } from 'react'
import { CodeEditor, CodePreview } from './SyntaxCode'
import { structuredOutputLanguage } from '../lib/syntax'
import {
  Activity,
  AlertCircle,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Info,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react'
import type {
  AgentMemoryFact,
  Artifact,
  McpPromptSchema,
  McpServerConfig,
  McpToolSchema,
  MdeTheme,
  TaskSession,
} from '../types'
import {
  clearAllMemoryFacts,
  discoverExternalMcpServer,
  executeMcpTool,
  exportMcpServersJson,
  getActiveMcpTools,
  getMcpPrompt,
  isEphemeralMcpServer,
  loadMemoryFacts,
  parseMcpServersJsonDetailed,
  pingExternalMcpServer,
  readMcpResource,
  removeMemoryFact,
  terminateMcpSession,
  upsertMemoryFact,
  type McpDiscoveryResult,
} from '../lib/mcpRegistry'

interface McpModalProps {
  open: boolean
  servers: McpServerConfig[]
  activeArtifact?: Artifact | null
  sessions: TaskSession[]
  theme: MdeTheme
  onClose: () => void
  onChangeServers: (next: McpServerConfig[]) => void
  onInsertPrompt?: (text: string) => void
}

type HubTab = 'servers' | 'install' | 'memory'
type ServerFilter = 'all' | 'active' | 'external'
type ServerSection = 'tools' | 'resources' | 'prompts'

interface HeaderPair {
  id: string
  key: string
  value: string
}

const SAMPLE_MCP_JSON = `{
  "mcpServers": {
    "my-remote-mcp": {
      "url": "https://your-mcp-server.example.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}`

function makeHeaderPair(key = '', value = ''): HeaderPair {
  return {
    id: `hdr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    key,
    value,
  }
}

function pairsToHeaders(pairs: HeaderPair[]): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const p of pairs) {
    const k = p.key.trim()
    const v = p.value.trim()
    if (k && v) {
      headers[k] = k.toLowerCase() === 'authorization' && !v.includes(' ') ? `Bearer ${v}` : v
    }
  }
  return headers
}

function headersToPairs(headers?: Record<string, string>): HeaderPair[] {
  if (!headers || Object.keys(headers).length === 0) return []
  return Object.entries(headers).map(([k, v]) => makeHeaderPair(k, v))
}

function buildArgsFromForm(
  tool: McpToolSchema,
  values: Record<string, string>,
): Record<string, unknown> {
  const props = tool.inputSchema?.properties ?? {}
  const result: Record<string, unknown> = {}
  for (const [key, schema] of Object.entries(props)) {
    const raw = values[key]
    if (raw === undefined || raw === '') continue
    if (schema.type === 'number' || schema.type === 'integer') {
      const n = Number(raw)
      if (Number.isFinite(n)) result[key] = n
    } else if (schema.type === 'boolean') {
      result[key] = raw === 'true'
    } else if (schema.type === 'array' || schema.type === 'object') {
      try {
        result[key] = JSON.parse(raw)
      } catch {
        result[key] = raw
      }
    } else {
      result[key] = raw
    }
  }
  return result
}

export function McpModal({
  open,
  servers,
  activeArtifact,
  sessions,
  theme,
  onClose,
  onChangeServers,
  onInsertPrompt,
}: McpModalProps) {
  const [hubTab, setHubTab] = useState<HubTab>('servers')
  const [expandedServerId, setExpandedServerId] = useState<string | null>('mde-studio-mcp')
  const [serverSections, setServerSections] = useState<Record<string, ServerSection>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [serverFilter, setServerFilter] = useState<ServerFilter>('all')

  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  const [pingingId, setPingingId] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Inline external server editor
  const [editingServerId, setEditingServerId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editUrl, setEditUrl] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editHeaders, setEditHeaders] = useState<HeaderPair[]>([])
  const [savingEdit, setSavingEdit] = useState(false)

  // Live tool tester state
  const [testingKey, setTestingKey] = useState<string | null>(null)
  const [toolInputMode, setToolInputMode] = useState<Record<string, 'form' | 'json'>>({})
  const [toolFormValues, setToolFormValues] = useState<Record<string, Record<string, string>>>({})
  const [toolArgsJson, setToolArgsJson] = useState<Record<string, string>>({})
  const [toolOutputs, setToolOutputs] = useState<Record<string, { ok: boolean; text: string; ms: number }>>({})

  // Resource reader state
  const [readingUri, setReadingUri] = useState<string | null>(null)
  const [resourceOutputs, setResourceOutputs] = useState<
    Record<string, { ok: boolean; text: string; mimeType?: string; ms: number }>
  >({})

  // Prompt preview state
  const [loadingPromptKey, setLoadingPromptKey] = useState<string | null>(null)
  const [promptArgValues, setPromptArgValues] = useState<Record<string, Record<string, string>>>({})
  const [promptOutputs, setPromptOutputs] = useState<
    Record<string, { ok: boolean; text: string; ms: number }>
  >({})

  // External MCP installer state
  const [installMode, setInstallMode] = useState<'form' | 'json'>('form')
  const [extName, setExtName] = useState('')
  const [extUrl, setExtUrl] = useState('')
  const [extDesc, setExtDesc] = useState('')
  const [extHeaders, setExtHeaders] = useState<HeaderPair[]>([])
  const [showSecrets, setShowSecrets] = useState(false)
  const [jsonInput, setJsonInput] = useState(SAMPLE_MCP_JSON)
  const [installing, setInstalling] = useState(false)
  const [testingConnection, setTestingConnection] = useState(false)
  const [probeResult, setProbeResult] = useState<McpDiscoveryResult | null>(null)
  const [installMsg, setInstallMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Memory state
  const [facts, setFacts] = useState<AgentMemoryFact[]>(() => loadMemoryFacts())
  const [memKey, setMemKey] = useState('')
  const [memVal, setMemVal] = useState('')
  const [memSearch, setMemSearch] = useState('')
  const [editingFactId, setEditingFactId] = useState<string | null>(null)
  const [editingFactVal, setEditingFactVal] = useState('')
  const [confirmClearMem, setConfirmClearMem] = useState(false)

  useEffect(() => {
    if (open) {
      setFacts(loadMemoryFacts())
      setConfirmClearMem(false)
    }
  }, [open])

  const activeToolsCount = useMemo(() => getActiveMcpTools(servers).length, [servers])
  const enabledServersCount = useMemo(
    () => servers.filter((s) => s.enabled && s.status === 'connected').length,
    [servers],
  )
  const totalResourcesCount = useMemo(
    () =>
      servers
        .filter((s) => s.enabled && s.status === 'connected')
        .reduce((sum, s) => sum + (s.resources?.length ?? 0), 0),
    [servers],
  )
  const totalPromptsCount = useMemo(
    () =>
      servers
        .filter((s) => s.enabled && s.status === 'connected')
        .reduce((sum, s) => sum + (s.prompts?.length ?? 0), 0),
    [servers],
  )
  const hasExternalServers = useMemo(() => servers.some((s) => s.kind === 'external'), [servers])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredServers = useMemo(() => {
    return servers.filter((server) => {
      if (serverFilter === 'active' && (!server.enabled || server.status !== 'connected')) return false
      if (serverFilter === 'external' && server.kind !== 'external') return false
      if (!normalizedQuery) return true
      if (
        server.name.toLowerCase().includes(normalizedQuery) ||
        server.description.toLowerCase().includes(normalizedQuery) ||
        server.id.toLowerCase().includes(normalizedQuery) ||
        (server.url ?? '').toLowerCase().includes(normalizedQuery)
      ) {
        return true
      }
      if (
        server.tools.some(
          (t) =>
            t.name.toLowerCase().includes(normalizedQuery) ||
            t.description.toLowerCase().includes(normalizedQuery),
        )
      ) {
        return true
      }
      if (
        (server.resources ?? []).some(
          (r) =>
            r.name.toLowerCase().includes(normalizedQuery) ||
            r.uri.toLowerCase().includes(normalizedQuery),
        )
      ) {
        return true
      }
      if (
        (server.prompts ?? []).some(
          (p) =>
            p.name.toLowerCase().includes(normalizedQuery) ||
            (p.title ?? '').toLowerCase().includes(normalizedQuery) ||
            (p.description ?? '').toLowerCase().includes(normalizedQuery),
        )
      ) {
        return true
      }
      return false
    })
  }, [servers, serverFilter, normalizedQuery])

  const filteredFacts = useMemo(() => {
    const q = memSearch.trim().toLowerCase()
    if (!q) return facts
    return facts.filter(
      (f) => f.key.toLowerCase().includes(q) || f.value.toLowerCase().includes(q),
    )
  }, [facts, memSearch])

  if (!open) return null

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500)
    } catch {
      // ignore clipboard denial
    }
  }

  const toggleServer = (id: string) => {
    const target = servers.find((s) => s.id === id)
    if (target?.kind === 'external' && target.enabled) {
      void terminateMcpSession(target)
    }
    onChangeServers(servers.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)))
  }

  const toggleToolEnabled = (serverId: string, toolName: string) => {
    onChangeServers(
      servers.map((s) => {
        if (s.id !== serverId) return s
        const prev = new Set(s.disabledTools ?? [])
        if (prev.has(toolName)) {
          prev.delete(toolName)
        } else {
          prev.add(toolName)
        }
        const nextDisabled = [...prev]
        return {
          ...s,
          disabledTools: nextDisabled.length ? nextDisabled : undefined,
        }
      }),
    )
  }

  const removeServer = (server: McpServerConfig) => {
    if (server.kind === 'external') {
      void terminateMcpSession(server)
    }
    if (editingServerId === server.id) setEditingServerId(null)
    onChangeServers(servers.filter((s) => s.id !== server.id))
  }

  const startEditServer = (server: McpServerConfig) => {
    setEditingServerId(server.id)
    setEditName(server.name)
    setEditUrl(server.url ?? '')
    setEditDesc(server.description)
    setEditHeaders(headersToPairs(server.headers))
    setExpandedServerId(server.id)
  }

  const handleSaveEditServer = async (server: McpServerConfig) => {
    const name = editName.trim()
    const url = editUrl.trim()
    if (!name || !url) return
    setSavingEdit(true)
    const headers = pairsToHeaders(editHeaders)
    const res = await discoverExternalMcpServer(url, headers, { serverId: server.id })
    onChangeServers(
      servers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              name,
              url,
              description: editDesc.trim() || res.serverInfo?.name || url,
              headers: Object.keys(headers).length ? headers : undefined,
              status: res.ok ? 'connected' : 'error',
              lastError: res.error,
              lastLatencyMs: res.latencyMs,
              protocolVersion: res.protocolVersion ?? s.protocolVersion,
              serverInfo: res.serverInfo ?? s.serverInfo,
              capabilities: res.capabilities ?? s.capabilities,
              instructions: res.instructions ?? s.instructions,
              tools: res.ok ? res.tools : s.tools,
              resources: res.ok ? res.resources : s.resources,
              prompts: res.ok ? res.prompts : s.prompts,
            }
          : s,
      ),
    )
    setSavingEdit(false)
    setEditingServerId(null)
  }

  const refreshExternalServer = async (server: McpServerConfig) => {
    if (!server.url) return
    setRefreshingId(server.id)
    const res = await discoverExternalMcpServer(server.url, server.headers, { serverId: server.id })
    onChangeServers(
      servers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              status: res.ok ? 'connected' : 'error',
              lastError: res.error,
              lastLatencyMs: res.latencyMs,
              protocolVersion: res.protocolVersion ?? s.protocolVersion,
              serverInfo: res.serverInfo ?? s.serverInfo,
              capabilities: res.capabilities ?? s.capabilities,
              instructions: res.instructions ?? s.instructions,
              tools: res.ok ? res.tools : s.tools,
              resources: res.ok ? res.resources : s.resources,
              prompts: res.ok ? res.prompts : s.prompts,
            }
          : s,
      ),
    )
    setRefreshingId(null)
  }

  const pingServer = async (server: McpServerConfig) => {
    setPingingId(server.id)
    const res = await pingExternalMcpServer(server)
    onChangeServers(
      servers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              status: res.ok ? 'connected' : 'error',
              lastError: res.error,
              lastLatencyMs: res.latencyMs,
            }
          : s,
      ),
    )
    setPingingId(null)
  }

  const handleRunTool = async (server: McpServerConfig, tool: McpToolSchema) => {
    const key = `${server.id}::${tool.name}`
    setTestingKey(key)
    const mode = toolInputMode[key] ?? 'form'
    let parsedArgs: Record<string, unknown> = {}

    if (mode === 'json') {
      const raw = toolArgsJson[key]?.trim()
      if (raw) {
        try {
          const parsed = JSON.parse(raw)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Arguments must be a JSON object')
          }
          parsedArgs = parsed as Record<string, unknown>
        } catch (err) {
          setToolOutputs((prev) => ({
            ...prev,
            [key]: {
              ok: false,
              text: err instanceof Error ? err.message : 'Invalid JSON arguments',
              ms: 0,
            },
          }))
          setTestingKey(null)
          return
        }
      }
    } else {
      parsedArgs = buildArgsFromForm(tool, toolFormValues[key] ?? {})
    }

    const res = await executeMcpTool(server, tool.name, parsedArgs, {
      activeArtifact,
      sessions,
      theme,
    })
    setToolOutputs((prev) => ({
      ...prev,
      [key]: { ok: res.ok, text: res.content, ms: res.durationMs },
    }))
    if (server.id === 'workspace-memory-mcp') {
      setFacts(loadMemoryFacts())
    }
    setTestingKey(null)
  }

  const switchToolMode = (serverId: string, tool: McpToolSchema, nextMode: 'form' | 'json') => {
    const key = `${serverId}::${tool.name}`
    if (nextMode === 'json') {
      const built = buildArgsFromForm(tool, toolFormValues[key] ?? {})
      if (Object.keys(built).length > 0 && !(toolArgsJson[key]?.trim())) {
        setToolArgsJson((prev) => ({ ...prev, [key]: JSON.stringify(built, null, 2) }))
      }
    } else {
      const raw = toolArgsJson[key]?.trim()
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const nextForm: Record<string, string> = {}
            for (const [k, v] of Object.entries(parsed)) {
              nextForm[k] = typeof v === 'string' ? v : JSON.stringify(v)
            }
            setToolFormValues((prev) => ({ ...prev, [key]: nextForm }))
          }
        } catch {
          // keep previous form values if JSON is incomplete
        }
      }
    }
    setToolInputMode((prev) => ({ ...prev, [key]: nextMode }))
  }

  const handleReadResource = async (server: McpServerConfig, uri: string) => {
    const key = `${server.id}::res::${uri}`
    setReadingUri(key)
    const res = await readMcpResource(server, uri, { activeArtifact, sessions, theme })
    setResourceOutputs((prev) => ({
      ...prev,
      [key]: { ok: res.ok, text: res.content, mimeType: res.mimeType, ms: res.durationMs },
    }))
    setReadingUri(null)
  }

  const handlePreviewPrompt = async (server: McpServerConfig, prompt: McpPromptSchema) => {
    const key = `${server.id}::prompt::${prompt.name}`
    setLoadingPromptKey(key)
    const res = await getMcpPrompt(server, prompt.name, promptArgValues[key] ?? {}, {
      activeArtifact,
      sessions,
      theme,
    })
    setPromptOutputs((prev) => ({
      ...prev,
      [key]: { ok: res.ok, text: res.combinedText, ms: res.durationMs },
    }))
    setLoadingPromptKey(null)
  }

  const handleTestConnection = async () => {
    const url = extUrl.trim()
    if (!url) {
      setInstallMsg({ ok: false, text: 'Enter a Streamable HTTP endpoint URL first.' })
      return
    }
    setTestingConnection(true)
    setInstallMsg(null)
    const headers = pairsToHeaders(extHeaders)
    const discovery = await discoverExternalMcpServer(url, headers)
    setProbeResult(discovery)
    if (discovery.ok && !extName.trim() && discovery.serverInfo?.name) {
      setExtName(discovery.serverInfo.name)
    }
    setTestingConnection(false)
  }

  const handleInstallForm = async () => {
    const name = extName.trim()
    const url = extUrl.trim()
    if (!name || !url) {
      setInstallMsg({ ok: false, text: 'Please enter both a server name and Streamable HTTP endpoint URL.' })
      return
    }
    setInstalling(true)
    setInstallMsg(null)

    const headers = pairsToHeaders(extHeaders)
    const id = `ext-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`
    const discovery = await discoverExternalMcpServer(url, headers, { serverId: id })

    const newServer: McpServerConfig = {
      id,
      name,
      description:
        extDesc.trim() ||
        (discovery.serverInfo?.name
          ? `${discovery.serverInfo.name}${discovery.serverInfo.version ? ` v${discovery.serverInfo.version}` : ''}`
          : url),
      kind: 'external',
      enabled: true,
      url,
      headers: Object.keys(headers).length ? headers : undefined,
      status: discovery.ok ? 'connected' : 'error',
      lastError: discovery.error,
      lastLatencyMs: discovery.latencyMs,
      protocolVersion: discovery.protocolVersion,
      serverInfo: discovery.serverInfo,
      capabilities: discovery.capabilities,
      instructions: discovery.instructions,
      tools: discovery.tools,
      resources: discovery.resources,
      prompts: discovery.prompts,
      addedAt: Date.now(),
    }

    onChangeServers([...servers, newServer])
    setInstalling(false)
    setProbeResult(null)

    if (discovery.ok) {
      const parts = [`${discovery.tools.length} tool(s)`]
      if (discovery.resources.length) parts.push(`${discovery.resources.length} resource(s)`)
      if (discovery.prompts.length) parts.push(`${discovery.prompts.length} prompt(s)`)
      setInstallMsg({
        ok: true,
        text: `Installed "${name}"! Discovered ${parts.join(', ')}.`,
      })
      setExtName('')
      setExtUrl('')
      setExtDesc('')
      setExtHeaders([])
      setExpandedServerId(id)
    } else {
      setInstallMsg({
        ok: false,
        text: `Saved "${name}", but connection failed: ${discovery.error}`,
      })
    }
  }

  const handleInstallJson = async () => {
    setInstalling(true)
    setInstallMsg(null)
    try {
      const parsed = parseMcpServersJsonDetailed(jsonInput)
      if (parsed.entries.length === 0) {
        const stdioNote =
          parsed.skippedStdio.length > 0
            ? ` Skipped local stdio server(s): ${parsed.skippedStdio.join(', ')} (browsers cannot spawn local commands — wrap them with an HTTP bridge like supergateway or mcp-proxy).`
            : ''
        setInstallMsg({
          ok: false,
          text: `No valid http/https Streamable MCP server URLs found in JSON.${stdioNote}`,
        })
        setInstalling(false)
        return
      }

      const added: McpServerConfig[] = []
      let connectedCount = 0
      for (const entry of parsed.entries) {
        const id = `ext-${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`
        const discovery = await discoverExternalMcpServer(entry.url, entry.headers, { serverId: id })
        if (discovery.ok) connectedCount++
        added.push({
          id,
          name: entry.name,
          description: discovery.serverInfo?.name
            ? `${discovery.serverInfo.name}${discovery.serverInfo.version ? ` v${discovery.serverInfo.version}` : ''}`
            : entry.url,
          kind: 'external',
          enabled: true,
          url: entry.url,
          headers: entry.headers,
          status: discovery.ok ? 'connected' : 'error',
          lastError: discovery.error,
          lastLatencyMs: discovery.latencyMs,
          protocolVersion: discovery.protocolVersion,
          serverInfo: discovery.serverInfo,
          capabilities: discovery.capabilities,
          instructions: discovery.instructions,
          tools: discovery.tools,
          resources: discovery.resources,
          prompts: discovery.prompts,
          addedAt: Date.now(),
        })
      }

      onChangeServers([...servers, ...added])
      const stdioNote =
        parsed.skippedStdio.length > 0
          ? ` Skipped stdio server(s): ${parsed.skippedStdio.join(', ')} (use an HTTP bridge).`
          : ''
      setInstallMsg({
        ok: connectedCount > 0,
        text: `Imported ${added.length} MCP server(s) (${connectedCount}/${added.length} connected).${stdioNote}`,
      })
    } catch (err) {
      setInstallMsg({
        ok: false,
        text: `Invalid JSON: ${err instanceof Error ? err.message : 'Parse error'}`,
      })
    } finally {
      setInstalling(false)
    }
  }

  const handleAddMemory = () => {
    if (!memKey.trim() || !memVal.trim()) return
    upsertMemoryFact(memKey, memVal)
    setFacts(loadMemoryFacts())
    setMemKey('')
    setMemVal('')
  }

  const handleSaveEditMemory = (fact: AgentMemoryFact) => {
    if (!editingFactVal.trim()) return
    upsertMemoryFact(fact.key, editingFactVal)
    setFacts(loadMemoryFacts())
    setEditingFactId(null)
  }

  const handleClearAllMemory = () => {
    if (!confirmClearMem) {
      setConfirmClearMem(true)
      return
    }
    setFacts(clearAllMemoryFacts())
    setConfirmClearMem(false)
  }

  return (
    <ModalDialog labelId="mcp-hub-title" className="max-w-3xl" onClose={onClose}>
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between border-b px-5 py-3.5"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plug className="h-4 w-4" />
          </span>
          <div>
            <h2 id="mcp-hub-title" className="text-sm font-semibold leading-tight">
              MCP Hub — Model Context Protocol
            </h2>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {enabledServersCount}/{servers.length} servers active · {activeToolsCount} tools
              {totalResourcesCount > 0 ? ` · ${totalResourcesCount} resources` : ''}
              {totalPromptsCount > 0 ? ` · ${totalPromptsCount} prompts` : ''}
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-label="Close MCP Hub"
          onClick={onClose}
          className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sub Tabs */}
      <div
        className="flex items-center justify-between gap-2 border-b px-4 py-2"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'servers', label: `MCP Servers (${servers.length})`, icon: Server },
              { id: 'install', label: 'Install External MCP', icon: Plus },
              { id: 'memory', label: `Agent Memory (${facts.length})`, icon: Brain },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = hubTab === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setHubTab(id)
                  if (id === 'memory') setFacts(loadMemoryFacts())
                }}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            )
          })}
        </div>

        {hubTab === 'servers' && hasExternalServers && (
          <button
            type="button"
            onClick={() => void copyText('export-mcp', exportMcpServersJson(servers))}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium hover:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
            title="Copy external mcpServers JSON config (headers redacted)"
          >
            {copiedKey === 'export-mcp' ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Download className="h-3 w-3" />
            )}
            <span>{copiedKey === 'export-mcp' ? 'Copied JSON' : 'Export JSON'}</span>
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-5">
        {/* TAB 1: INSTALLED SERVERS */}
        {hubTab === 'servers' && (
          <div className="space-y-3">
            {/* Search & Filter Bar */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search servers, tools, resources, or prompts..."
                  className="w-full rounded-lg border py-1.5 pr-7 pl-8 text-xs outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border-hairline)',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div
                className="flex shrink-0 items-center gap-0.5 rounded-lg p-0.5 text-[11px]"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'active', label: 'Active' },
                    { id: 'external', label: 'External' },
                  ] as const
                ).map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setServerFilter(id)}
                    className="rounded-md px-2.5 py-1 font-medium transition-colors"
                    style={{
                      backgroundColor: serverFilter === id ? 'var(--bg-surface)' : 'transparent',
                      color: serverFilter === id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredServers.length === 0 ? (
              <div
                className="rounded-xl border border-dashed py-10 text-center text-xs"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                No MCP servers or tools match your filter.
              </div>
            ) : (
              filteredServers.map((server) => {
                const isExpanded = Boolean(normalizedQuery) || expandedServerId === server.id
                const disabledSet = new Set(server.disabledTools ?? [])
                const enabledToolsInServer = server.tools.filter((t) => !disabledSet.has(t.name)).length
                const resources = server.resources ?? []
                const prompts = server.prompts ?? []
                const hasMultiplePrimitives = resources.length > 0 || prompts.length > 0
                const activeSection: ServerSection = serverSections[server.id] ?? 'tools'
                const ephemeral = isEphemeralMcpServer(server)

                const visibleTools = normalizedQuery
                  ? server.tools.filter(
                      (t) =>
                        t.name.toLowerCase().includes(normalizedQuery) ||
                        t.description.toLowerCase().includes(normalizedQuery) ||
                        server.name.toLowerCase().includes(normalizedQuery),
                    )
                  : server.tools

                return (
                  <div
                    key={server.id}
                    className="overflow-hidden rounded-xl border transition-opacity"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                      opacity: server.enabled ? 1 : 0.72,
                    }}
                  >
                    {/* Server Header Row */}
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <button
                        type="button"
                        onClick={() => setExpandedServerId(isExpanded && !normalizedQuery ? null : server.id)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      >
                        <span className="mt-0.5 shrink-0" style={{ color: 'var(--text-muted)' }}>
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-semibold">{server.name}</span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                              style={{
                                backgroundColor:
                                  server.kind === 'builtin'
                                    ? 'var(--accent-soft)'
                                    : 'var(--bg-hover)',
                                color:
                                  server.kind === 'builtin'
                                    ? 'var(--accent-ink)'
                                    : 'var(--text-secondary)',
                              }}
                            >
                              {server.kind === 'builtin' ? 'Built-in' : 'External HTTP'}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                server.status === 'connected'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {server.status === 'connected' ? (
                                <CheckCircle2 className="h-2.5 w-2.5" />
                              ) : (
                                <AlertCircle className="h-2.5 w-2.5" />
                              )}
                              {enabledToolsInServer}/{server.tools.length} tools
                              {typeof server.lastLatencyMs === 'number' && server.kind === 'external'
                                ? ` · ${server.lastLatencyMs}ms`
                                : ''}
                            </span>
                            {resources.length > 0 && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'var(--bg-hover)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {resources.length} res
                              </span>
                            )}
                            {prompts.length > 0 && (
                              <span
                                className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                                style={{
                                  backgroundColor: 'var(--bg-hover)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {prompts.length} prompts
                              </span>
                            )}
                            {ephemeral && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
                                title="Servers with custom headers or credential-like URLs stay in memory only and are cleared on page reload."
                              >
                                <ShieldAlert className="h-2.5 w-2.5" />
                                Session-only
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {server.description}
                          </div>
                          {server.kind === 'external' && server.url && (
                            <div
                              className="mt-0.5 truncate font-mono text-[10px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {server.url}
                              {server.protocolVersion ? ` · MCP ${server.protocolVersion}` : ''}
                            </div>
                          )}
                          {server.lastError && server.status === 'error' && (
                            <div className="mt-1 font-mono text-[10px] text-amber-600 dark:text-amber-400">
                              {server.lastError}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {server.kind === 'external' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void pingServer(server)}
                              disabled={pingingId === server.id}
                              title="Ping server (JSON-RPC ping)"
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Activity
                                className={`h-3.5 w-3.5 ${pingingId === server.id ? 'animate-pulse text-[var(--accent)]' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => void refreshExternalServer(server)}
                              disabled={refreshingId === server.id}
                              title="Refresh capabilities (tools/resources/prompts)"
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${refreshingId === server.id ? 'animate-spin' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                editingServerId === server.id
                                  ? setEditingServerId(null)
                                  : startEditServer(server)
                              }
                              title="Edit server URL & headers"
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeServer(server)}
                              title="Remove MCP Server"
                              className="rounded-lg p-1.5 hover:bg-red-500/10 hover:text-red-500"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <input
                          type="checkbox"
                          checked={server.enabled}
                          onChange={() => toggleServer(server.id)}
                          title={server.enabled ? 'Disable server' : 'Enable server'}
                          className="ml-1 h-4 w-4 cursor-pointer accent-[var(--accent)]"
                        />
                      </div>
                    </div>

                    {/* Inline External Server Editor */}
                    {editingServerId === server.id && (
                      <div
                        className="space-y-2.5 border-t p-3.5"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <div className="text-[11px] font-semibold">Edit External MCP Server</div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="Server name"
                            className="rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          />
                          <input
                            type="url"
                            value={editUrl}
                            onChange={(e) => setEditUrl(e.target.value)}
                            placeholder="https://example.com/mcp"
                            className="rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          />
                        </div>
                        <input
                          type="text"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Description"
                          className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        />

                        {/* Custom Headers Editor */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                              Custom Headers (session-only)
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditHeaders((prev) => [...prev, makeHeaderPair()])}
                              className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                              style={{ color: 'var(--accent)' }}
                            >
                              <Plus className="h-3 w-3" /> Add header
                            </button>
                          </div>
                          {editHeaders.map((pair) => (
                            <div key={pair.id} className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={pair.key}
                                onChange={(e) =>
                                  setEditHeaders((prev) =>
                                    prev.map((p) => (p.id === pair.id ? { ...p, key: e.target.value } : p)),
                                  )
                                }
                                placeholder="Header (e.g. Authorization)"
                                className="w-40 rounded-lg border px-2 py-1 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-hairline)',
                                }}
                              />
                              <input
                                type={showSecrets ? 'text' : 'password'}
                                value={pair.value}
                                onChange={(e) =>
                                  setEditHeaders((prev) =>
                                    prev.map((p) => (p.id === pair.id ? { ...p, value: e.target.value } : p)),
                                  )
                                }
                                placeholder="Value"
                                className="flex-1 rounded-lg border px-2 py-1 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-hairline)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => setEditHeaders((prev) => prev.filter((p) => p.id !== pair.id))}
                                className="rounded p-1 hover:bg-red-500/10 hover:text-red-500"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingServerId(null)}
                            className="rounded-lg border px-3 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => void handleSaveEditServer(server)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                            style={{ backgroundColor: 'var(--accent)' }}
                          >
                            {savingEdit && <Loader2 className="h-3 w-3 animate-spin" />}
                            <span>Save & Reconnect</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Expanded Server Inspector */}
                    {isExpanded && (
                      <div
                        className="space-y-2.5 border-t p-3"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        {/* Server Instructions Banner */}
                        {server.instructions && (
                          <div
                            className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px]"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                            <span>{server.instructions}</span>
                          </div>
                        )}

                        {/* Primitive Sub-Tabs (Tools / Resources / Prompts) */}
                        {hasMultiplePrimitives && (
                          <div
                            className="inline-flex items-center gap-1 rounded-lg p-0.5 text-[11px]"
                            style={{ backgroundColor: 'var(--bg-subtle)' }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setServerSections((prev) => ({ ...prev, [server.id]: 'tools' }))
                              }
                              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium"
                              style={{
                                backgroundColor: activeSection === 'tools' ? 'var(--bg-surface)' : 'transparent',
                                color: activeSection === 'tools' ? 'var(--text-primary)' : 'var(--text-muted)',
                              }}
                            >
                              <Wrench className="h-3 w-3" />
                              <span>Tools ({enabledToolsInServer}/{server.tools.length})</span>
                            </button>
                            {resources.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setServerSections((prev) => ({ ...prev, [server.id]: 'resources' }))
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium"
                                style={{
                                  backgroundColor:
                                    activeSection === 'resources' ? 'var(--bg-surface)' : 'transparent',
                                  color:
                                    activeSection === 'resources' ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                <BookOpen className="h-3 w-3" />
                                <span>Resources ({resources.length})</span>
                              </button>
                            )}
                            {prompts.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setServerSections((prev) => ({ ...prev, [server.id]: 'prompts' }))
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium"
                                style={{
                                  backgroundColor:
                                    activeSection === 'prompts' ? 'var(--bg-surface)' : 'transparent',
                                  color:
                                    activeSection === 'prompts' ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                <Sparkles className="h-3 w-3" />
                                <span>Prompts ({prompts.length})</span>
                              </button>
                            )}
                          </div>
                        )}

                        {/* SECTION: TOOLS */}
                        {activeSection === 'tools' && (
                          <div className="space-y-2">
                            {visibleTools.length === 0 ? (
                              <div className="py-2 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                                {server.tools.length === 0
                                  ? 'No tools discovered on this server. Click Refresh to retry.'
                                  : 'No tools match your search.'}
                              </div>
                            ) : (
                              visibleTools.map((tool) => {
                                const key = `${server.id}::${tool.name}`
                                const result = toolOutputs[key]
                                const isRunningTool = testingKey === key
                                const toolEnabled = !disabledSet.has(tool.name)
                                const props = tool.inputSchema?.properties ?? {}
                                const propEntries = Object.entries(props)
                                const requiredSet = new Set(tool.inputSchema?.required ?? [])
                                const inputMode = toolInputMode[key] ?? 'form'
                                const formVals = toolFormValues[key] ?? {}

                                return (
                                  <div
                                    key={tool.name}
                                    className="space-y-2 rounded-lg border p-2.5"
                                    style={{
                                      backgroundColor: 'var(--bg-subtle)',
                                      borderColor: 'var(--border-hairline)',
                                      opacity: toolEnabled ? 1 : 0.6,
                                    }}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex min-w-0 items-start gap-2">
                                        <input
                                          type="checkbox"
                                          checked={toolEnabled}
                                          onChange={() => toggleToolEnabled(server.id, tool.name)}
                                          title={toolEnabled ? 'Disable tool for AI Agent' : 'Enable tool for AI Agent'}
                                          className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[var(--accent)]"
                                        />
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span
                                              className="font-mono text-xs font-semibold"
                                              style={{ color: 'var(--accent)' }}
                                            >
                                              {tool.name}
                                            </span>
                                            {tool.annotations?.readOnlyHint && (
                                              <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700 dark:text-emerald-400">
                                                Read-only
                                              </span>
                                            )}
                                            {tool.annotations?.destructiveHint && (
                                              <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-[9px] font-medium text-red-600 dark:text-red-400">
                                                Destructive
                                              </span>
                                            )}
                                            {tool.annotations?.openWorldHint && (
                                              <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[9px] font-medium text-sky-700 dark:text-sky-400">
                                                External
                                              </span>
                                            )}
                                          </div>
                                          <div
                                            className="mt-0.5 text-[11px]"
                                            style={{ color: 'var(--text-secondary)' }}
                                          >
                                            {tool.description}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex shrink-0 items-center gap-1.5">
                                        {propEntries.length > 0 && (
                                          <div
                                            className="flex rounded-md border p-0.5 text-[10px]"
                                            style={{
                                              borderColor: 'var(--border-hairline)',
                                              backgroundColor: 'var(--bg-surface)',
                                            }}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => switchToolMode(server.id, tool, 'form')}
                                              className="rounded px-1.5 py-0.5 font-medium"
                                              style={{
                                                backgroundColor:
                                                  inputMode === 'form' ? 'var(--bg-subtle)' : 'transparent',
                                                color:
                                                  inputMode === 'form' ? 'var(--text-primary)' : 'var(--text-muted)',
                                              }}
                                            >
                                              Form
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => switchToolMode(server.id, tool, 'json')}
                                              className="rounded px-1.5 py-0.5 font-medium"
                                              style={{
                                                backgroundColor:
                                                  inputMode === 'json' ? 'var(--bg-subtle)' : 'transparent',
                                                color:
                                                  inputMode === 'json' ? 'var(--text-primary)' : 'var(--text-muted)',
                                              }}
                                            >
                                              JSON
                                            </button>
                                          </div>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => void handleRunTool(server, tool)}
                                          disabled={isRunningTool}
                                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                                          style={{ backgroundColor: 'var(--accent)' }}
                                        >
                                          {isRunningTool ? (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                          ) : (
                                            <Play className="h-3 w-3" />
                                          )}
                                          <span>Test</span>
                                        </button>
                                      </div>
                                    </div>

                                    {/* Smart Form or JSON Args */}
                                    {propEntries.length > 0 &&
                                      (inputMode === 'form' ? (
                                        <div className="grid gap-1.5 sm:grid-cols-2">
                                          {propEntries.map(([propName, schema]) => {
                                            const isReq = requiredSet.has(propName)
                                            const val = formVals[propName] ?? ''
                                            const setVal = (v: string) =>
                                              setToolFormValues((prev) => ({
                                                ...prev,
                                                [key]: { ...(prev[key] ?? {}), [propName]: v },
                                              }))
                                            return (
                                              <div key={propName} className="space-y-0.5">
                                                <label
                                                  className="flex items-center gap-1 font-mono text-[10px]"
                                                  style={{ color: 'var(--text-secondary)' }}
                                                >
                                                  <span>{propName}</span>
                                                  {isReq && <span className="text-red-500">*</span>}
                                                  {schema.type && (
                                                    <span style={{ color: 'var(--text-muted)' }}>
                                                      ({schema.type})
                                                    </span>
                                                  )}
                                                </label>
                                                {schema.enum && schema.enum.length > 0 ? (
                                                  <select
                                                    value={val}
                                                    onChange={(e) => setVal(e.target.value)}
                                                    className="w-full rounded-md border px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                                                    style={{
                                                      backgroundColor: 'var(--bg-surface)',
                                                      borderColor: 'var(--border-hairline)',
                                                    }}
                                                  >
                                                    <option value="">-- select --</option>
                                                    {schema.enum.map((opt) => (
                                                      <option key={opt} value={opt}>
                                                        {opt}
                                                      </option>
                                                    ))}
                                                  </select>
                                                ) : schema.type === 'boolean' ? (
                                                  <select
                                                    value={val}
                                                    onChange={(e) => setVal(e.target.value)}
                                                    className="w-full rounded-md border px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                                                    style={{
                                                      backgroundColor: 'var(--bg-surface)',
                                                      borderColor: 'var(--border-hairline)',
                                                    }}
                                                  >
                                                    <option value="">-- unset --</option>
                                                    <option value="true">true</option>
                                                    <option value="false">false</option>
                                                  </select>
                                                ) : (
                                                  <input
                                                    type={
                                                      schema.type === 'number' || schema.type === 'integer'
                                                        ? 'number'
                                                        : 'text'
                                                    }
                                                    value={val}
                                                    onChange={(e) => setVal(e.target.value)}
                                                    placeholder={schema.description ?? propName}
                                                    className="w-full rounded-md border px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                                                    style={{
                                                      backgroundColor: 'var(--bg-surface)',
                                                      borderColor: 'var(--border-hairline)',
                                                    }}
                                                  />
                                                )}
                                              </div>
                                            )
                                          })}
                                        </div>
                                      ) : (
                                        <CodeEditor
                                          language="json"
                                          rows={2}
                                          aria-label={`JSON arguments for ${tool.name}`}
                                          value={toolArgsJson[key] ?? ''}
                                          onChange={(e) =>
                                            setToolArgsJson((prev) => ({
                                              ...prev,
                                              [key]: e.target.value,
                                            }))
                                          }
                                          placeholder={`{"${propEntries[0][0]}": "..."}`}
                                          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] [--editor-padding:.375rem_.625rem] focus-within:border-[var(--accent)]"
                                        />
                                      ))}

                                    {/* Tool Output */}
                                    {result && (
                                      <div
                                        className="rounded-md border p-2 font-mono text-[11px]"
                                        style={{
                                          backgroundColor: 'var(--bg-surface)',
                                          borderColor: result.ok
                                            ? 'var(--border-hairline)'
                                            : 'rgba(239,68,68,0.4)',
                                          color: result.ok ? 'var(--text-secondary)' : '#dc2626',
                                        }}
                                      >
                                        <div className="mb-1 flex items-center justify-between text-[10px]">
                                          <span>{`[${result.ok ? 'OK' : 'ERR'} · ${result.ms}ms]`}</span>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => void copyText(key, result.text)}
                                              className="inline-flex items-center gap-0.5 hover:underline"
                                              style={{ color: 'var(--text-muted)' }}
                                            >
                                              {copiedKey === key ? (
                                                <Check className="h-3 w-3 text-emerald-500" />
                                              ) : (
                                                <Copy className="h-3 w-3" />
                                              )}
                                              <span>{copiedKey === key ? 'Copied' : 'Copy'}</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setToolOutputs((prev) => {
                                                  const next = { ...prev }
                                                  delete next[key]
                                                  return next
                                                })
                                              }
                                              className="hover:underline"
                                              style={{ color: 'var(--text-muted)' }}
                                            >
                                              Clear
                                            </button>
                                          </div>
                                        </div>
                                        <div className="max-h-40 overflow-auto">
                                          <CodePreview
                                            value={result.text}
                                            language={structuredOutputLanguage(result.text)}
                                          />
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )
                              })
                            )}
                          </div>
                        )}

                        {/* SECTION: RESOURCES */}
                        {activeSection === 'resources' && (
                          <div className="space-y-2">
                            {resources.map((res) => {
                              const key = `${server.id}::res::${res.uri}`
                              const output = resourceOutputs[key]
                              const isReading = readingUri === key
                              return (
                                <div
                                  key={res.uri}
                                  className="space-y-2 rounded-lg border p-2.5"
                                  style={{
                                    backgroundColor: 'var(--bg-subtle)',
                                    borderColor: 'var(--border-hairline)',
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                                        <span className="text-xs font-semibold">{res.title || res.name}</span>
                                        {res.mimeType && (
                                          <span
                                            className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                                            style={{
                                              backgroundColor: 'var(--bg-hover)',
                                              color: 'var(--text-muted)',
                                            }}
                                          >
                                            {res.mimeType}
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        {res.uri}
                                      </div>
                                      {res.description && (
                                        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                          {res.description}
                                        </div>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => void handleReadResource(server, res.uri)}
                                      disabled={isReading}
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                                      style={{ backgroundColor: 'var(--accent)' }}
                                    >
                                      {isReading ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Eye className="h-3 w-3" />
                                      )}
                                      <span>Read</span>
                                    </button>
                                  </div>

                                  {output && (
                                    <div
                                      className="rounded-md border p-2 font-mono text-[11px]"
                                      style={{
                                        backgroundColor: 'var(--bg-surface)',
                                        borderColor: output.ok
                                          ? 'var(--border-hairline)'
                                          : 'rgba(239,68,68,0.4)',
                                        color: output.ok ? 'var(--text-secondary)' : '#dc2626',
                                      }}
                                    >
                                      <div className="mb-1 flex items-center justify-between text-[10px]">
                                        <span>{`[${output.ok ? 'OK' : 'ERR'} · ${output.ms}ms]`}</span>
                                        <button
                                          type="button"
                                          onClick={() => void copyText(key, output.text)}
                                          className="inline-flex items-center gap-0.5 hover:underline"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          {copiedKey === key ? (
                                            <Check className="h-3 w-3 text-emerald-500" />
                                          ) : (
                                            <Copy className="h-3 w-3" />
                                          )}
                                          <span>{copiedKey === key ? 'Copied' : 'Copy'}</span>
                                        </button>
                                      </div>
                                      <div className="max-h-40 overflow-auto">
                                        <CodePreview
                                          value={output.text}
                                          language={structuredOutputLanguage(output.text)}
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {/* SECTION: PROMPTS */}
                        {activeSection === 'prompts' && (
                          <div className="space-y-2">
                            {prompts.map((prompt) => {
                              const key = `${server.id}::prompt::${prompt.name}`
                              const output = promptOutputs[key]
                              const isLoading = loadingPromptKey === key
                              const argsList = prompt.arguments ?? []
                              const argVals = promptArgValues[key] ?? {}

                              return (
                                <div
                                  key={prompt.name}
                                  className="space-y-2 rounded-lg border p-2.5"
                                  style={{
                                    backgroundColor: 'var(--bg-subtle)',
                                    borderColor: 'var(--border-hairline)',
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                                        <span className="text-xs font-semibold">
                                          {prompt.title || prompt.name}
                                        </span>
                                        <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                          {prompt.name}
                                        </span>
                                      </div>
                                      {prompt.description && (
                                        <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                          {prompt.description}
                                        </div>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => void handlePreviewPrompt(server, prompt)}
                                      disabled={isLoading}
                                      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                                      style={{ backgroundColor: 'var(--accent)' }}
                                    >
                                      {isLoading ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Play className="h-3 w-3" />
                                      )}
                                      <span>Render</span>
                                    </button>
                                  </div>

                                  {argsList.length > 0 && (
                                    <div className="grid gap-1.5 sm:grid-cols-2">
                                      {argsList.map((arg) => (
                                        <div key={arg.name} className="space-y-0.5">
                                          <label
                                            className="flex items-center gap-1 font-mono text-[10px]"
                                            style={{ color: 'var(--text-secondary)' }}
                                          >
                                            <span>{arg.name}</span>
                                            {arg.required && <span className="text-red-500">*</span>}
                                          </label>
                                          <input
                                            type="text"
                                            value={argVals[arg.name] ?? ''}
                                            onChange={(e) =>
                                              setPromptArgValues((prev) => ({
                                                ...prev,
                                                [key]: { ...(prev[key] ?? {}), [arg.name]: e.target.value },
                                              }))
                                            }
                                            placeholder={arg.description ?? arg.name}
                                            className="w-full rounded-md border px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                                            style={{
                                              backgroundColor: 'var(--bg-surface)',
                                              borderColor: 'var(--border-hairline)',
                                            }}
                                          />
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  {output && (
                                    <div
                                      className="space-y-2 rounded-md border p-2 text-xs"
                                      style={{
                                        backgroundColor: 'var(--bg-surface)',
                                        borderColor: output.ok
                                          ? 'var(--border-hairline)'
                                          : 'rgba(239,68,68,0.4)',
                                        color: output.ok ? 'var(--text-primary)' : '#dc2626',
                                      }}
                                    >
                                      <div className="whitespace-pre-wrap text-[11px] leading-relaxed">
                                        {output.text}
                                      </div>
                                      {output.ok && onInsertPrompt && (
                                        <div className="flex justify-end">
                                          <button
                                            type="button"
                                            onClick={() => onInsertPrompt(output.text)}
                                            className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white"
                                            style={{ backgroundColor: 'var(--accent)' }}
                                          >
                                            <MessageSquarePlus className="h-3 w-3" />
                                            <span>Use in Chat</span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}

        {/* TAB 2: INSTALL EXTERNAL MCP */}
        {hubTab === 'install' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div
                className="flex items-center gap-1 rounded-lg p-0.5"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => setInstallMode('form')}
                  className="flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: installMode === 'form' ? 'var(--bg-surface)' : 'transparent',
                  }}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Connect via URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInstallMode('json')}
                  className="flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: installMode === 'json' ? 'var(--bg-surface)' : 'transparent',
                  }}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Import mcpServers JSON</span>
                </button>
              </div>
            </div>

            {installMode === 'form' ? (
              <div className="space-y-3">
                {/* Quick Fill Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: 'Local MCP Bridge',
                      name: 'Local MCP Server',
                      url: 'http://localhost:3001/mcp',
                      desc: 'Local Streamable HTTP MCP Server',
                    },
                    {
                      label: 'Cloudflare Worker MCP',
                      name: 'Cloudflare MCP',
                      url: 'https://my-mcp.workers.dev/mcp',
                      desc: 'Remote MCP Server on Cloudflare Workers',
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setExtName(preset.name)
                        setExtUrl(preset.url)
                        setExtDesc(preset.desc)
                        setProbeResult(null)
                      }}
                      className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:border-[var(--accent)]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      className="mb-1 block text-[11px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      MCP Server Name *
                    </label>
                    <input
                      type="text"
                      value={extName}
                      onChange={(e) => setExtName(e.target.value)}
                      placeholder="e.g. Notion MCP, GitHub MCP"
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      className="mb-1 block text-[11px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Streamable HTTP URL *
                    </label>
                    <input
                      type="url"
                      value={extUrl}
                      onChange={(e) => {
                        setExtUrl(e.target.value)
                        setProbeResult(null)
                      }}
                      placeholder="https://example.com/mcp"
                      className="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none focus:border-[var(--accent)]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    />
                  </div>
                </div>

                {/* Custom Headers Section */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      className="text-[11px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Custom Headers (optional · cleared on page reload)
                    </label>
                    <div className="flex items-center gap-2">
                      {extHeaders.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowSecrets((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] hover:underline"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {showSecrets ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          <span>{showSecrets ? 'Hide' : 'Show'}</span>
                        </button>
                      )}
                      {!extHeaders.some((h) => h.key.toLowerCase() === 'authorization') && (
                        <button
                          type="button"
                          onClick={() =>
                            setExtHeaders((prev) => [...prev, makeHeaderPair('Authorization', 'Bearer ')])
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          + Bearer Token
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExtHeaders((prev) => [...prev, makeHeaderPair()])}
                        className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Plus className="h-3 w-3" /> Add Header
                      </button>
                    </div>
                  </div>

                  {extHeaders.map((pair) => (
                    <div key={pair.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={pair.key}
                        onChange={(e) =>
                          setExtHeaders((prev) =>
                            prev.map((p) => (p.id === pair.id ? { ...p, key: e.target.value } : p)),
                          )
                        }
                        placeholder="Header name (e.g. X-API-Key)"
                        className="w-44 rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      />
                      <input
                        type={showSecrets ? 'text' : 'password'}
                        value={pair.value}
                        onChange={(e) =>
                          setExtHeaders((prev) =>
                            prev.map((p) => (p.id === pair.id ? { ...p, value: e.target.value } : p)),
                          )
                        }
                        placeholder="Header value"
                        className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setExtHeaders((prev) => prev.filter((p) => p.id !== pair.id))}
                        className="rounded-lg p-1.5 hover:bg-red-500/10 hover:text-red-500"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div>
                  <label
                    className="mb-1 block text-[11px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Description (optional)
                  </label>
                  <input
                    type="text"
                    value={extDesc}
                    onChange={(e) => setExtDesc(e.target.value)}
                    placeholder="Connect external APIs or databases"
                    className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  />
                </div>

                {/* Test Connection Result */}
                {probeResult && (
                  <div
                    className={`rounded-xl p-3 text-xs ${
                      probeResult.ok
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {probeResult.ok ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>
                            Connected
                            {probeResult.serverInfo?.name ? ` to ${probeResult.serverInfo.name}` : ''}
                            {probeResult.serverInfo?.version ? ` v${probeResult.serverInfo.version}` : ''}
                            {typeof probeResult.latencyMs === 'number' ? ` (${probeResult.latencyMs}ms)` : ''}
                          </span>
                        </div>
                        <div className="text-[11px] opacity-90">
                          MCP {probeResult.protocolVersion} · {probeResult.tools.length} tool(s),{' '}
                          {probeResult.resources.length} resource(s), {probeResult.prompts.length} prompt(s)
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{probeResult.error}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTestConnection()}
                    disabled={testingConnection || installing}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    {testingConnection ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Activity className="h-3.5 w-3.5" />
                    )}
                    <span>Test Connection</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleInstallForm()}
                    disabled={installing || testingConnection}
                    className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {installing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plug className="h-3.5 w-3.5" />
                    )}
                    <span>Connect & Add Server</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Paste standard <code>mcpServers</code> JSON config (Streamable HTTP/HTTPS endpoints; local{' '}
                  <code>stdio</code> commands require an HTTP bridge):
                </div>
                <CodeEditor
                  rows={9}
                  language="json"
                  aria-label="MCP server configuration JSON"
                  value={jsonInput}
                  onChange={(e) => setJsonInput(e.target.value)}
                  className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs [--editor-padding:.75rem] focus-within:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => void handleInstallJson()}
                  disabled={installing}
                  className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {installing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>Import & Connect All</span>
                </button>
              </div>
            )}

            {installMsg && (
              <div
                className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
                  installMsg.ok
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                }`}
              >
                {installMsg.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{installMsg.text}</span>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: AGENT MEMORY */}
        {hubTab === 'memory' && (
          <div className="space-y-4">
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Persistent workspace memory (powered by <code>workspace-memory-mcp</code>) — add facts here or type{' '}
              <strong>&ldquo;Remember that company: Acme Corp&rdquo;</strong> directly in chat.
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={memKey}
                onChange={(e) => setMemKey(e.target.value)}
                placeholder="Key e.g. company, currency"
                className="rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)] sm:w-44"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              />
              <input
                type="text"
                value={memVal}
                onChange={(e) => setMemVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddMemory()
                }}
                placeholder="Fact or preference for the agent to remember..."
                className="flex-1 rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                }}
              />
              <button
                type="button"
                onClick={handleAddMemory}
                className="inline-flex items-center justify-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            {facts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                    style={{ color: 'var(--text-muted)' }}
                  />
                  <input
                    type="text"
                    value={memSearch}
                    onChange={(e) => setMemSearch(e.target.value)}
                    placeholder="Filter saved memory..."
                    className="w-full rounded-lg border py-1.5 pr-3 pl-8 text-xs outline-none focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copyText('export-mem', JSON.stringify(facts, null, 2))}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {copiedKey === 'export-mem' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'export-mem' ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllMemory}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      confirmClearMem
                        ? 'border-red-500 bg-red-500 text-white'
                        : 'hover:border-red-500/50 hover:text-red-500'
                    }`}
                    style={
                      confirmClearMem
                        ? undefined
                        : {
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{confirmClearMem ? 'Click again to clear all' : 'Clear All'}</span>
                  </button>
                </div>
              </div>
            )}

            {filteredFacts.length === 0 ? (
              <div
                className="rounded-xl border border-dashed py-10 text-center text-xs"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                {facts.length === 0
                  ? 'No facts saved in Workspace Memory yet'
                  : 'No memory facts match your filter'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredFacts.map((fact) => {
                  const isEditing = editingFactId === fact.id
                  return (
                    <div
                      key={fact.id}
                      className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-ink)',
                          }}
                        >
                          {fact.key}
                        </span>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingFactVal}
                            onChange={(e) => setEditingFactVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEditMemory(fact)
                              if (e.key === 'Escape') setEditingFactId(null)
                            }}
                            autoFocus
                            className="flex-1 rounded border px-2 py-0.5 text-xs outline-none focus:border-[var(--accent)]"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          />
                        ) : (
                          <span className="truncate">{fact.value}</span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveEditMemory(fact)}
                              className="rounded-md p-1 text-emerald-600 hover:bg-emerald-500/10"
                              title="Save"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingFactId(null)}
                              className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFactId(fact.id)
                              setEditingFactVal(fact.value)
                            }}
                            className="rounded-md p-1 hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-muted)' }}
                            title="Edit fact"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setFacts(removeMemoryFact(fact.id))}
                          className="rounded-md p-1 hover:bg-red-500/10 hover:text-red-500"
                          style={{ color: 'var(--text-muted)' }}
                          title="Delete fact"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div
        className="flex shrink-0 items-center justify-between border-t px-5 py-3 text-[11px]"
        style={{
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-muted)',
        }}
      >
        <span>MCP Streamable HTTP (2025-03-26) · Tools, Resources & Prompts</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          Done
        </button>
      </div>
    </ModalDialog>
  )
}
