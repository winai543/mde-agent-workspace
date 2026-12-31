export type MdeTheme = 'light' | 'dark' | 'ocean'

export type AgentMode =
  | 'auto'
  | 'research'
  | 'dashboard'
  | 'presentation'
  | 'demo'
  | 'email'
  | 'image'

export type ToolKind =
  | 'plan'
  | 'search'
  | 'analyze'
  | 'write'
  | 'validate'
  | 'preview'
  | 'export'
  | 'mcp'

export interface McpToolSchema {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, { type: string; description?: string; enum?: string[] }>
    required?: string[]
  }
}

export interface McpServerConfig {
  id: string
  name: string
  description: string
  kind: 'builtin' | 'external'
  enabled: boolean
  url?: string
  headers?: Record<string, string>
  status: 'connected' | 'disconnected' | 'error'
  lastError?: string
  tools: McpToolSchema[]
  addedAt: number
}

export interface AgentMemoryFact {
  id: string
  key: string
  value: string
  createdAt: number
}

export type StepStatus = 'pending' | 'running' | 'done' | 'error'

export interface AgentStep {
  id: string
  kind: ToolKind
  title: string
  detail: string
  command?: string
  output?: string
  mcpServer?: string
  mcpTool?: string
  status: StepStatus
  startedAt: number
  finishedAt?: number
  artifactId?: string
  snapshotMarkdown?: string
}

export interface AgentPlanItem {
  id: string
  label: string
  done: boolean
  outline?: string[]
}

export interface Artifact {
  id: string
  title: string
  filename: string
  category: 'dashboard' | 'presentation' | 'report' | 'architecture' | 'demo' | 'email' | 'image'
  markdown: string
  image?: RasterImage
  updatedAt: number
  diagnosticsCount?: number
}

export interface AttachedFile {
  id: string
  name: string
  size: number
  type: string
  content: string
  image?: RasterImage
}

export interface RasterImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'
  base64: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  mode?: AgentMode
  attachments?: Array<Pick<AttachedFile, 'id' | 'name' | 'size' | 'image'>>
  plan?: AgentPlanItem[]
  steps?: AgentStep[]
  artifactIds?: string[]
  suggestions?: { artifactId?: string; items: string[] }
  isStreaming?: boolean
}

export interface TaskSession {
  id: string
  title: string
  mode: AgentMode
  status: 'idle' | 'running' | 'completed' | 'error'
  pinned?: boolean
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
  artifacts: Artifact[]
  activeArtifactId: string | null
}

export type LlmProvider = 'builtin' | 'openai' | 'gemini' | 'custom'

export interface LlmWorkflowSettings {
  enabled?: boolean
  plannerModel?: string
  suggestionsModel?: string
  suggestionsEnabled?: boolean
}

export interface AgentSettings {
  provider: LlmProvider
  apiKey: string
  baseUrl: string
  model: string
  modelsByProvider?: Partial<Record<LlmProvider, string>>
  imageModelsByProvider?: Partial<Record<LlmProvider, string>>
  workflowByProvider?: Partial<Record<LlmProvider, LlmWorkflowSettings>>
  geminiApiVersion?: 'v1' | 'v1beta'
  openaiApiMode?: 'chat' | 'responses'
  llmStreaming?: boolean
  llmTools?: boolean
  systemPrompt: string
  theme: MdeTheme
  allowDemos: boolean
  showDiagnostics: boolean
}
