import type { AgentMode, McpServerConfig } from '../types'
import { getActiveMcpTools, isWorkspaceBrowserMcp } from './mcpRegistry.ts'

type ActiveTool = ReturnType<typeof getActiveMcpTools>[number]

const browserInteraction = /(?:\b(?:browser|navigate|click|type into|fill|submit|login|sign in|tabs?|form)\b|เปิดเว็บ|เบราว์เซอร์|คลิก|กรอก|เข้าสู่ระบบ|สลับแท็บ|ฟอร์ม)/i
const webRequest = /https?:\/\/|\b(?:online|internet|web|search the web|browse|fact.check|latest|current events)\b|ค้นเว็บ|ค้นหาบนเว็บ|อินเทอร์เน็ต|ข้อมูลล่าสุด|ข่าวล่าสุด/i
const documentEdit = /\b(?:edit|replace|change|update|revise|append|add|remove|fix|refine|patch|modify|adjust|polish|rewrite|expand|improve|shorten|translate)\b|แก้|เปลี่ยน|ปรับ|เพิ่ม|ลบ|เขียนใหม่|แปล|ย่อ/i
const review = /\b(?:review|validate|audit|inspect|outline|check|diagnostic)\b|ตรวจ|โครงสร้าง/i

export function getWebReaders(tools: ActiveTool[]) {
  const browser = tools.find(({ server, tool }) =>
    isWorkspaceBrowserMcp(server) && tool.name === 'browser_read_url')
  const direct = tools.find(({ server, tool }) =>
    server.kind === 'builtin' && server.id === 'web-fetch-mcp' && tool.name === 'fetch_public_url')
  return { browser, direct }
}

export function selectTaskMcpTools(servers: McpServerConfig[], task: {
  prompt: string
  priorPrompt?: string
  mode: AgentMode
  hasDocument: boolean
  hasTextAttachment: boolean
  hasCsv: boolean
  hasArtifacts: boolean
}) {
  const tools = getActiveMcpTools(servers)
  const { browser, direct } = getWebReaders(tools)
  const browserId = browser?.server.id ?? tools.find(({ server }) => isWorkspaceBrowserMcp(server))?.server.id
  const webContext = webRequest.test(task.prompt)
  const webFollowup = /^(?:(?:and|also|continue|summarize it)\b|แล้ว|ต่อ|สรุปให้)/i.test(task.prompt.trim()) &&
    Boolean(task.priorPrompt && webRequest.test(task.priorPrompt))
  const screenshot = /\b(?:screenshot|screen capture)\b|ภาพหน้าจอ|แคปหน้าจอ/i.test(task.prompt)
  const interact = browserInteraction.test(task.prompt) || screenshot
  const needsWeb = webContext || webFollowup || interact
  const needsData = task.hasCsv || task.mode === 'dashboard' ||
    /\b(?:chart|graph|dataset|average|median|sum|analytics|roi|cagr|payback|finance)\b|คำนวณ|วิเคราะห์ข้อมูล|กราฟ|ค่าเฉลี่ย|ผลรวม/i.test(task.prompt)

  return tools.filter(entry => {
    const { server, tool: { name } } = entry
    if (isWorkspaceBrowserMcp(server)) {
      if (server.id !== browserId) return false
      if (name === 'browser_evaluate') {
        return /\b(?:browser_evaluate|(?:run|execute|evaluate)\s+(?:page\s+)?javascript)\b|รัน\s*javascript/i.test(task.prompt)
      }
      if (name === 'browser_screenshot') return screenshot
      if (name === 'browser_search_web') return webContext || webFollowup
      if (name === 'browser_read_url') return needsWeb
      return interact || (!browser && !direct && needsWeb && (name === 'browser_navigate' || name === 'browser_extract_content'))
    }
    if (server.kind === 'builtin' && server.id === 'web-fetch-mcp') return needsWeb && !browser && entry === direct
    if (server.kind === 'builtin' && server.id === 'mde-studio-mcp') {
      if (name === 'mde_read_source') return task.hasDocument || task.hasTextAttachment
      if (name === 'mde_patch_artifact') return task.hasDocument && documentEdit.test(task.prompt)
      if (name === 'mde_inspect_document' || name === 'mde_validate') return task.hasDocument && review.test(task.prompt)
      if (name === 'mde_compile_email') return task.hasDocument && /\b(?:compile|export)\b|คอมไพล์|ส่งออก/i.test(task.prompt) &&
        (task.mode === 'email' || /\b(?:mjml|email)\b|อีเมล/i.test(task.prompt))
    }
    if (server.kind === 'builtin' && server.id === 'data-analytics-mcp') return needsData
    if (server.kind === 'builtin' && server.id === 'workspace-memory-mcp') {
      if (name === 'workspace_search_artifacts') return task.hasArtifacts &&
        /\b(?:earlier|previous|saved|workspace|past|existing|find)\b|งานเก่า|เอกสารเดิม|ค้นเอกสาร|ที่บันทึก/i.test(task.prompt)
      return /\b(?:memory|remember|forget|recall|preference)\b|จำไว้|ช่วยจำ|ลืม|ความจำ|จำได้/i.test(task.prompt)
    }
    return true
  }).sort((a, b) => a.qualifiedName.localeCompare(b.qualifiedName, 'en'))
}
