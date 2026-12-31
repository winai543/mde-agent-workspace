import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Globe,
  Loader2,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  X,
} from 'lucide-react'
import type {
  AgentMemoryFact,
  Artifact,
  McpServerConfig,
  MdeTheme,
  TaskSession,
} from '../types'
import {
  discoverExternalMcpServer,
  executeMcpTool,
  loadMemoryFacts,
  parseMcpServersJson,
  removeMemoryFact,
  upsertMemoryFact,
} from '../lib/mcpRegistry'

interface McpModalProps {
  open: boolean
  servers: McpServerConfig[]
  activeArtifact?: Artifact | null
  sessions: TaskSession[]
  theme: MdeTheme
  onClose: () => void
  onChangeServers: (next: McpServerConfig[]) => void
}

type HubTab = 'servers' | 'install' | 'memory'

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

export function McpModal({
  open,
  servers,
  activeArtifact,
  sessions,
  theme,
  onClose,
  onChangeServers,
}: McpModalProps) {
  const [hubTab, setHubTab] = useState<HubTab>('servers')
  const [expandedServerId, setExpandedServerId] = useState<string | null>('mde-studio-mcp')
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  // Live tool tester state
  const [testingKey, setTestingKey] = useState<string | null>(null)
  const [toolArgsJson, setToolArgsJson] = useState<Record<string, string>>({})
  const [toolOutputs, setToolOutputs] = useState<Record<string, { ok: boolean; text: string; ms: number }>>({})

  // External MCP installer state
  const [installMode, setInstallMode] = useState<'form' | 'json'>('form')
  const [extName, setExtName] = useState('')
  const [extUrl, setExtUrl] = useState('')
  const [extToken, setExtToken] = useState('')
  const [extDesc, setExtDesc] = useState('')
  const [jsonInput, setJsonInput] = useState(SAMPLE_MCP_JSON)
  const [installing, setInstalling] = useState(false)
  const [installMsg, setInstallMsg] = useState<{ ok: boolean; text: string } | null>(null)

  // Memory state
  const [facts, setFacts] = useState<AgentMemoryFact[]>(() => loadMemoryFacts())
  const [memKey, setMemKey] = useState('')
  const [memVal, setMemVal] = useState('')

  useEffect(() => {
    if (open) setFacts(loadMemoryFacts())
  }, [open])

  if (!open) return null

  const enabledServersCount = servers.filter((s) => s.enabled && s.status === 'connected').length
  const totalToolsCount = servers
    .filter((s) => s.enabled && s.status === 'connected')
    .reduce((sum, s) => sum + s.tools.length, 0)

  const toggleServer = (id: string) => {
    onChangeServers(
      servers.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)),
    )
  }

  const removeServer = (id: string) => {
    onChangeServers(servers.filter((s) => s.id !== id))
  }

  const refreshExternalServer = async (server: McpServerConfig) => {
    if (!server.url) return
    setRefreshingId(server.id)
    const res = await discoverExternalMcpServer(server.url, server.headers)
    onChangeServers(
      servers.map((s) =>
        s.id === server.id
          ? {
              ...s,
              status: res.ok ? 'connected' : 'error',
              lastError: res.error,
              tools: res.ok ? res.tools : s.tools,
            }
          : s,
      ),
    )
    setRefreshingId(null)
  }

  const handleRunTool = async (server: McpServerConfig, toolName: string) => {
    const key = `${server.id}::${toolName}`
    setTestingKey(key)
    let parsedArgs: Record<string, unknown> = {}
    const raw = toolArgsJson[key]?.trim()
    if (raw) {
      try {
        parsedArgs = JSON.parse(raw)
      } catch {
        setToolOutputs((prev) => ({
          ...prev,
          [key]: { ok: false, text: 'Invalid JSON arguments', ms: 0 },
        }))
        setTestingKey(null)
        return
      }
    }

    const res = await executeMcpTool(server, toolName, parsedArgs, {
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

  const handleInstallForm = async () => {
    const name = extName.trim()
    const url = extUrl.trim()
    if (!name || !url) {
      setInstallMsg({ ok: false, text: 'Please enter both a server name and Streamable HTTP endpoint URL.' })
      return
    }
    setInstalling(true)
    setInstallMsg(null)

    const headers: Record<string, string> = {}
    if (extToken.trim()) {
      headers.Authorization = extToken.trim().startsWith('Bearer ')
        ? extToken.trim()
        : `Bearer ${extToken.trim()}`
    }

    const discovery = await discoverExternalMcpServer(url, headers)
    const id = `ext-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`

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
      tools: discovery.tools,
      addedAt: Date.now(),
    }

    onChangeServers([...servers, newServer])
    setInstalling(false)

    if (discovery.ok) {
      setInstallMsg({
        ok: true,
        text: `Installed "${name}" successfully! Discovered ${discovery.tools.length} MCP tool(s).`,
      })
      setExtName('')
      setExtUrl('')
      setExtToken('')
      setExtDesc('')
      setExpandedServerId(id)
    } else {
      setInstallMsg({
        ok: false,
        text: `Saved "${name}", but connection failed: ${discovery.error}. Verify URL or CORS headers and click Refresh later.`,
      })
    }
  }

  const handleInstallJson = async () => {
    setInstalling(true)
    setInstallMsg(null)
    try {
      const entries = parseMcpServersJson(jsonInput)
      if (entries.length === 0) {
        setInstallMsg({ ok: false, text: 'No valid http/https MCP server URLs found in JSON.' })
        setInstalling(false)
        return
      }

      const added: McpServerConfig[] = []
      let connectedCount = 0
      for (const entry of entries) {
        const discovery = await discoverExternalMcpServer(entry.url, entry.headers)
        if (discovery.ok) connectedCount++
        added.push({
          id: `ext-${entry.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`,
          name: entry.name,
          description: entry.url,
          kind: 'external',
          enabled: true,
          url: entry.url,
          headers: entry.headers,
          status: discovery.ok ? 'connected' : 'error',
          lastError: discovery.error,
          tools: discovery.tools,
          addedAt: Date.now(),
        })
      }

      onChangeServers([...servers, ...added])
      setInstallMsg({
        ok: connectedCount > 0,
        text: `Imported ${added.length} MCP server(s) (${connectedCount}/${added.length} connected).`,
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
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
              <h2 className="text-sm font-semibold leading-tight">
                MCP Hub — Model Context Protocol
              </h2>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {enabledServersCount} servers active · {totalToolsCount} tools ready for AI Agent
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub Tabs */}
        <div
          className="flex items-center gap-1 border-b px-4 py-2"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* TAB 1: INSTALLED SERVERS */}
          {hubTab === 'servers' && (
            <div className="space-y-3">
              {servers.map((server) => {
                const isExpanded = expandedServerId === server.id
                return (
                  <div
                    key={server.id}
                    className="overflow-hidden rounded-xl border"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <button
                        type="button"
                        onClick={() => setExpandedServerId(isExpanded ? null : server.id)}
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
                              {server.tools.length} tools
                            </span>
                          </div>
                          <div
                            className="mt-0.5 text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {server.description}
                          </div>
                          {server.lastError && server.status === 'error' && (
                            <div className="mt-1 font-mono text-[10px] text-amber-600">
                              {server.lastError}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {server.kind === 'external' && (
                          <>
                            <button
                              type="button"
                              onClick={() => refreshExternalServer(server)}
                              disabled={refreshingId === server.id}
                              title="Refresh tool list (tools/list)"
                              className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${refreshingId === server.id ? 'animate-spin' : ''}`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeServer(server.id)}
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
                          className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                        />
                      </div>
                    </div>

                    {/* Expanded Tool Inspector & Live Tester */}
                    {isExpanded && (
                      <div
                        className="border-t p-3 space-y-2"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        {server.tools.length === 0 ? (
                          <div className="py-2 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                            No tools discovered on this server. Click Refresh to retry.
                          </div>
                        ) : (
                          server.tools.map((tool) => {
                            const key = `${server.id}::${tool.name}`
                            const result = toolOutputs[key]
                            const isRunningTool = testingKey === key
                            const propNames = Object.keys(tool.inputSchema?.properties ?? {})
                            return (
                              <div
                                key={tool.name}
                                className="rounded-lg border p-2.5 space-y-2"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  borderColor: 'var(--border-hairline)',
                                }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-mono text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                                      {tool.name}
                                    </div>
                                    <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                      {tool.description}
                                    </div>
                                    {propNames.length > 0 && (
                                      <div className="mt-1 font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                        params: {propNames.join(', ')}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRunTool(server, tool.name)}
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

                                {propNames.length > 0 && (
                                  <input
                                    type="text"
                                    value={toolArgsJson[key] ?? ''}
                                    onChange={(e) =>
                                      setToolArgsJson((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    placeholder={`JSON args e.g. {"${propNames[0]}": "..."} (optional)`}
                                    className="w-full rounded-md border px-2.5 py-1 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      borderColor: 'var(--border-hairline)',
                                    }}
                                  />
                                )}

                                {result && (
                                  <pre
                                    className="max-h-36 overflow-auto rounded-md border p-2 font-mono text-[11px] whitespace-pre-wrap"
                                    style={{
                                      backgroundColor: 'var(--bg-surface)',
                                      borderColor: result.ok
                                        ? 'var(--border-hairline)'
                                        : 'rgba(239,68,68,0.4)',
                                      color: result.ok ? 'var(--text-secondary)' : '#dc2626',
                                    }}
                                  >
                                    {`[${result.ok ? 'OK' : 'ERR'} · ${result.ms}ms]\n${result.text}`}
                                  </pre>
                                )}
                              </div>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {/* TAB 2: INSTALL EXTERNAL MCP */}
          {hubTab === 'install' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 rounded-lg p-0.5" style={{ backgroundColor: 'var(--bg-subtle)' }}>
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
                      <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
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
                      <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Streamable HTTP URL *
                      </label>
                      <input
                        type="url"
                        value={extUrl}
                        onChange={(e) => setExtUrl(e.target.value)}
                        placeholder="https://example.com/mcp"
                        className="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none focus:border-[var(--accent)]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Bearer Token (optional). Servers with headers are cleared on reload.
                    </label>
                    <input
                      type="password"
                      value={extToken}
                      onChange={(e) => setExtToken(e.target.value)}
                      placeholder="Bearer ..."
                      className="w-full rounded-lg border px-3 py-2 text-xs outline-none focus:border-[var(--accent)]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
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

                  <button
                    type="button"
                    onClick={handleInstallForm}
                    disabled={installing}
                    className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                    <span>Connect & Discover Tools (JSON-RPC 2.0)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Paste standard <code>mcpServers</code> JSON config (HTTP/HTTPS Streamable MCP endpoints):
                  </div>
                  <textarea
                    rows={9}
                    value={jsonInput}
                    onChange={(e) => setJsonInput(e.target.value)}
                    spellCheck={false}
                    className="w-full rounded-xl border p-3 font-mono text-xs outline-none focus:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleInstallJson}
                    disabled={installing}
                    className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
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

              {facts.length === 0 ? (
                <div
                  className="rounded-xl border border-dashed py-10 text-center text-xs"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-muted)',
                  }}
                >
                  No facts saved in Workspace Memory yet
                </div>
              ) : (
                <div className="space-y-2">
                  {facts.map((fact) => (
                    <div
                      key={fact.id}
                      className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="min-w-0">
                        <span
                          className="mr-2 rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-ink)',
                          }}
                        >
                          {fact.key}
                        </span>
                        <span>{fact.value}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFacts(removeMemoryFact(fact.id))}
                        className="rounded-md p-1 hover:bg-red-500/10 hover:text-red-500"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between border-t px-5 py-3 text-[11px]"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <span>MCP Streamable HTTP · JSON-RPC 2.0 Standard</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
