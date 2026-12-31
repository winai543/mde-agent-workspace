import type {
  AgentMode,
  AgentPlanItem,
  AgentSettings,
  AgentStep,
  Artifact,
  AttachedFile,
  ChatMessage,
  McpServerConfig,
  TaskSession,
} from '../types'
import { validateMde } from './mde'
import { matchBuiltinScenario } from './scenarios'
import {
  executeMcpTool,
  getActiveMcpTools,
  recallMemoryFacts,
} from './mcpRegistry'

export interface AgentRunCallbacks {
  onPlanUpdate: (plan: AgentPlanItem[]) => void
  onStepUpdate: (steps: AgentStep[]) => void
  onArtifactUpdate: (artifact: Artifact) => void
  onSummaryUpdate: (content: string, isStreaming: boolean) => void
}

export interface AgentRunContext {
  currentArtifact?: Artifact | null
  history?: ChatMessage[]
  attachments?: AttachedFile[]
  mcpServers?: McpServerConfig[]
  sessions?: TaskSession[]
}

const MDE_AGENT_SYSTEM_PROMPT = `You are MDE Agent, an autonomous AI workspace assistant that produces rich, interactive Markdown documents rendered by the @winai/mde engine with @winai/mde/ui plugins.

Always respond in the same language as the user (Thai or English).
Structure your response into TWO parts using these exact tags:
<summary>
A concise, helpful summary in MDE Markdown explaining what you created and key takeaways.
</summary>
<artifact title="Short Document Title" filename="document-name.md" category="report">
The complete, rich MDE Markdown document!
</artifact>

Allowed artifact categories: dashboard, presentation, report, architecture, demo, email.
You can use these @winai/mde + @winai/mde/ui features inside <artifact>:
- Inline badges & highlights: :badge[Ready]{variant=accent}, ==highlighted text==, :kbd[Ctrl]
- Callouts: ::: callout {type=tip title="Title"} ... :::
- Tabs: :::: tabs {label="Label"} ::: tab {title="Tab 1"} ... ::: ::::
- Steps: :::: steps {label="Steps"} ::: step {title="Step 1"} ... ::: ::::
- Hero: ::: hero {eyebrow="TAG"} ... :::
- Grid & Metrics: ::: grid {columns=3} ::: metric {label="Label" value="100%"} ::: :::
- Charts: \`\`\`chart with valid JSON for bar, line, area, pie, donut, combo, gauge, stacked-bar, horizontal-bar, sparkline
- Flow diagrams: \`\`\`flow with Step A -> Step B -> Step C
- Mermaid diagrams: \`\`\`mermaid
- Dashboards: ::::: dashboard {title="..." columns=4} :::: kpi {...} :::: :::: panel {title="..." span=2} ... :::: :::::
- Presentations: :::::: presentation {title="..." theme=ocean ratio=16:9} ::::: slide {layout=cover title="..." subtitle="..."} ... ::::: ::::::
- Email (category="email"): YAML front matter (title, preview, webUrl), ::: hero, ::: button {title="..." href="..."}, ::: card, :::: tabs
- Interactive Checklists: - [ ] Task item
- KaTeX Math: $x^2$ or $$ ... $$
- Runnable HTML/JS Demo: ::: demo {title="Demo"} \`\`\`html ... \`\`\` :::
Make sure nested colons have strictly MORE colons on outer blocks than inner blocks.`

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function isFollowupRefinement(prompt: string): boolean {
  return /^(add|update|append|expand|refine|include|improve|insert|create\s+an?\s+(?:faq|table|chart|checklist))/i.test(
    prompt.trim(),
  )
}

function buildCsvAnalysisMarkdown(file: AttachedFile, prompt: string): string {
  const lines = file.content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const rows = lines.slice(0, 26).map((line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, '')))
  const headers = rows[0] ?? ['Column 1', 'Column 2']
  const bodyRows = rows.slice(1)

  const tableHeader = `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |`
  const tableBody = bodyRows
    .map((r) => `| ${headers.map((_, idx) => r[idx] ?? '').join(' | ')} |`)
    .join('\n')

  let numCol = -1
  for (let c = 1; c < headers.length; c++) {
    const numericCount = bodyRows.filter((r) => r[c] && Number.isFinite(Number(r[c]))).length
    if (numericCount >= Math.max(2, Math.floor(bodyRows.length * 0.6))) {
      numCol = c
      break
    }
  }

  let chartBlock = ''
  if (numCol >= 0 && bodyRows.length > 0) {
    const sample = bodyRows.slice(0, 12)
    const labels = sample.map((r) => r[0] || '-')
    const values = sample.map((r) => Number(r[numCol]) || 0)
    chartBlock = `
## Data Visualization (${headers[numCol]})

\`\`\`chart
${JSON.stringify(
  {
    type: 'bar',
    title: `${headers[numCol]} by ${headers[0]}`,
    labels,
    series: [{ name: headers[numCol], values }],
  },
  null,
  2,
)}
\`\`\`
`
  }

  return `# Dataset Analysis: ${file.name}

:badge[CSV Auto-Analysis]{variant=accent} :badge[${bodyRows.length} rows]{variant=muted}

::: grid {columns=3}
::: metric {label="Source File" value="${file.name}"}
:::
::: metric {label="Total Rows" value="${Math.max(0, lines.length - 1)}"}
:::
::: metric {label="Columns" value="${headers.length}"}
:::
:::

${prompt ? `> **Analysis Prompt:** ${prompt}\n` : ''}${chartBlock}
## Interactive Data Table

${tableHeader}
${tableBody}
`
}

function buildAttachedFileMarkdown(files: AttachedFile[], prompt: string): {
  title: string
  filename: string
  category: Artifact['category']
  markdown: string
  summary: string
} {
  const first = files[0]
  if (/\.csv$/i.test(first.name)) {
    const md = buildCsvAnalysisMarkdown(first, prompt)
    return {
      title: `Dataset Analysis: ${first.name}`,
      filename: `${first.name.replace(/\.csv$/i, '')}-report.md`,
      category: 'dashboard',
      markdown: md,
      summary: `Parsed **${first.name}** and generated an interactive searchable table with an auto-detected chart :badge[CSV Parsed]{variant=accent}\n\nExplore and export the report from the **Workspace** panel on the right.`,
    }
  }

  if (/\.md$/i.test(first.name)) {
    return {
      title: first.name,
      filename: first.name,
      category: 'report',
      markdown: first.content,
      summary: `Imported **${first.name}** into **MDE Studio** :badge[Imported]{variant=accent}\n\nPreview, edit in the **Source** tab, or ask the agent to refine and extend it.`,
    }
  }

  const ext = first.name.split('.').pop()?.toLowerCase() || 'txt'
  const md = `# File Review & Context: ${first.name}

:badge[Attached Context]{variant=accent} :badge[${(first.size / 1024).toFixed(1)} KB]{variant=muted}

::: callout {type=info title="Attached Context"}
Files loaded: ${files.map((f) => `\`${f.name}\``).join(', ')}
:::

## Source Content

\`\`\`${ext}
${first.content.slice(0, 8000)}
\`\`\`

## Next Steps

- [x] Load and inspect attached file content in Workspace
- [ ] Request summary, refactoring, or conversion into a Dashboard or Slide Deck
`
  return {
    title: `Review: ${first.name}`,
    filename: `${first.name.replace(/\.[^.]+$/, '')}-analysis.md`,
    category: 'report',
    markdown: md,
    summary: `Loaded **${first.name}** (${(first.size / 1024).toFixed(1)} KB) into the Workspace. Connect an OpenAI or Gemini API key in **Settings** for deep LLM code/document analysis, or refine directly in the **Source** tab.`,
  }
}

function buildRefinementBlock(prompt: string): { label: string; block: string } {
  const lower = prompt.toLowerCase()

  if (/faq|question/.test(lower)) {
    return {
      label: 'Frequently Asked Questions (FAQ)',
      block: `

## Frequently Asked Questions (FAQ)

::: disclosure {title="Which export formats are supported?" open=true}
You can export directly as **Markdown (\`.md\`)**, **Standalone HTML (\`.html\`)**, **PDF (Print)**, or **Responsive Email (\`.mjml\` / \`.html\`)** from the **Files** tab.
:::

::: disclosure {title="Can I edit the content and chart data directly?"}
Yes. Switch to the **Source** tab to modify Markdown or chart JSON — the preview and MDE Validator update in real time.
:::
`,
    }
  }

  if (/table|compar/.test(lower)) {
    return {
      label: 'Comparison Table',
      block: `

## Approach Comparison Table

| Dimension | Traditional Workflow | MDE Agent Workspace | Expected Impact |
| --- | --- | --- | --- |
| Authoring Time | 2–4 hours | 5–10 minutes | ~85% faster |
| Deliverable Format | Static plain text | Interactive Dashboards & Slides | Higher clarity |
| Multi-Channel Export | Manual reformatting | One-click \`.md\`, \`.html\`, \`.mjml\` | Zero rework |
`,
    }
  }

  if (/chart|graph|metric|trend|stat/.test(lower)) {
    return {
      label: 'Performance Comparison Chart',
      block: `

## Performance Comparison Chart

\`\`\`chart
{
  "type": "bar",
  "title": "Before vs. After Optimization",
  "labels": ["Speed", "Accuracy", "Satisfaction", "Readiness"],
  "series": [
    {"name": "Before", "values": [52, 68, 64, 58]},
    {"name": "After", "values": [92, 95, 91, 96]}
  ]
}
\`\`\`
`,
    }
  }

  if (/checklist|todo|task|verify/.test(lower)) {
    return {
      label: 'Verification Checklist',
      block: `

## Verification Checklist

- [x] Review core document structure and formatting
- [ ] Verify all figures, charts, and external links
- [ ] Share live preview with stakeholders for feedback
- [ ] Export final deliverable for distribution
`,
    }
  }

  return {
    label: `Update: ${prompt.trim().slice(0, 48)}`,
    block: `

## Additional Section: ${prompt.trim()}

::: callout {type=info title="Latest Agent Update"}
Appended details for **"${prompt.trim()}"** to this artifact. You can edit this section directly in the **Source** tab or prompt for further refinements.
:::
`,
  }
}

async function runBuiltinAgent(
  prompt: string,
  mode: AgentMode,
  context: AgentRunContext,
  callbacks: AgentRunCallbacks,
  signal?: AbortSignal,
) {
  const { currentArtifact, attachments, mcpServers = [], sessions = [] } = context
  const findServer = (id: string) => mcpServers.find((s) => s.id === id && s.enabled)

  // 1. Direct Memory Save Intent ("remember that...")
  const rememberMatch = prompt.trim().match(/^remember(?:\s+that)?\s*[:\-]?\s*(.+)$/i)
  const memoryServer = findServer('workspace-memory-mcp')
  if (rememberMatch && memoryServer) {
    const rawFact = rememberMatch[1].trim()
    const [rawKey, ...rest] = rawFact.includes(':')
      ? rawFact.split(':')
      : rawFact.includes('=')
        ? rawFact.split('=')
        : ['user_preference', rawFact]
    const key = rawKey.trim() || 'user_preference'
    const value = (rest.length ? rest.join(':') : rawFact).trim()

    const plan: AgentPlanItem[] = [
      { id: 'p-0', label: 'Invoke MCP: workspace-memory-mcp::memory_save_fact', done: false },
    ]
    callbacks.onPlanUpdate([...plan])

    const step: AgentStep = {
      id: makeId('step'),
      kind: 'mcp',
      title: 'Save fact to Workspace Memory',
      detail: `${key} = ${value}`,
      command: `mcp.call workspace-memory-mcp::memory_save_fact`,
      mcpServer: memoryServer.name,
      mcpTool: 'memory_save_fact',
      status: 'running',
      startedAt: Date.now(),
    }
    callbacks.onStepUpdate([step])
    const res = await executeMcpTool(memoryServer, 'memory_save_fact', { key, value }, { sessions }, signal)
    step.status = res.ok ? 'done' : 'error'
    step.finishedAt = Date.now()
    step.output = res.content
    plan[0].done = true
    callbacks.onPlanUpdate([...plan])
    callbacks.onStepUpdate([step])
    callbacks.onSummaryUpdate(
      `Saved to **Workspace Memory (MCP)** :badge[Memory Saved]{variant=accent}\n\n- **${key}**: ${value}\n\nThis fact will automatically be recalled as context in future runs. Manage all facts in **MCP Hub → Agent Memory**.`,
      false,
    )
    return
  }

  // 2. Direct Public URL Fetch via web-fetch-mcp
  const urlMatch = prompt.match(/https?:\/\/[^\s]+/i)
  const webServer = findServer('web-fetch-mcp')
  if (urlMatch && webServer && /fetch|read|analyze|summarize|get|inspect/.test(prompt.toLowerCase())) {
    const targetUrl = urlMatch[0]
    const artifactId = makeId('art')
    const plan: AgentPlanItem[] = [
      { id: 'p-0', label: 'Fetch URL content via web-fetch-mcp', done: false },
      { id: 'p-1', label: 'Format summary as an MDE document', done: false },
    ]
    callbacks.onPlanUpdate([...plan])
    const step: AgentStep = {
      id: makeId('step'),
      kind: 'mcp',
      title: 'Fetch Public URL',
      detail: targetUrl,
      command: `mcp.call web-fetch-mcp::fetch_public_url`,
      mcpServer: webServer.name,
      mcpTool: 'fetch_public_url',
      status: 'running',
      startedAt: Date.now(),
      artifactId,
    }
    callbacks.onStepUpdate([step])
    const res = await executeMcpTool(webServer, 'fetch_public_url', { url: targetUrl }, {}, signal)
    step.status = res.ok ? 'done' : 'error'
    step.finishedAt = Date.now()
    step.output = res.ok ? `Fetched ${res.content.length} chars from ${targetUrl}` : res.content
    plan[0].done = true
    plan[1].done = true
    callbacks.onPlanUpdate([...plan])
    callbacks.onStepUpdate([step])

    const md = `# URL Context Summary\n\n:badge[Web Fetch MCP]{variant=accent}\n\n**Source:** ${targetUrl}\n\n${
      res.ok
        ? `\`\`\`\n${res.content.slice(0, 3500)}\n\`\`\``
        : `::: callout {type=warning title="Direct Browser Fetch Blocked"}\n${res.content} (Target origin may restrict browser CORS. Connect a remote External MCP Server in **MCP Hub** for server-side fetching.)\n:::`
    }`
    callbacks.onArtifactUpdate({
      id: artifactId,
      title: 'Web Fetch Summary',
      filename: 'web-fetch-summary.md',
      category: 'report',
      markdown: md,
      updatedAt: Date.now(),
    })
    callbacks.onSummaryUpdate(
      res.ok
        ? `Fetched **${targetUrl}** via \`web-fetch-mcp\`. Review the content in the **Workspace** panel.`
        : `Attempted to fetch **${targetUrl}** via \`web-fetch-mcp\`, but the target blocked browser CORS (${res.content}).`,
      false,
    )
    return
  }

  // Handle attached files in Built-in mode
  if (attachments && attachments.length > 0) {
    const result = buildAttachedFileMarkdown(attachments, prompt)
    const artifactId = makeId('art')
    const plan: AgentPlanItem[] = [
      { id: 'p-0', label: `Read attached files (${attachments.map((f) => f.name).join(', ')})`, done: false },
      { id: 'p-1', label: 'Analyze structure and build MDE artifact', done: false },
      { id: 'p-2', label: 'Validate directives with MDE Validator', done: false },
    ]
    callbacks.onPlanUpdate([...plan])

    const steps: AgentStep[] = [
      {
        id: makeId('step'),
        kind: 'analyze',
        title: 'Read attached files',
        detail: `${attachments.length} file(s): ${attachments.map((f) => f.name).join(', ')}`,
        command: `workspace.import ${attachments[0].name}`,
        status: 'running',
        startedAt: Date.now(),
        artifactId,
      },
    ]
    callbacks.onStepUpdate([...steps])
    await delay(420, signal)
    steps[0].status = 'done'
    steps[0].finishedAt = Date.now()
    steps[0].output = `Imported ${attachments.reduce((s, f) => s + f.size, 0)} bytes.`
    plan[0].done = true
    callbacks.onPlanUpdate([...plan])
    callbacks.onStepUpdate([...steps])

    const writeStep: AgentStep = {
      id: makeId('step'),
      kind: 'write',
      title: 'Generate MDE report',
      detail: `Write output to ${result.filename}`,
      command: `workspace.write ${result.filename}`,
      status: 'running',
      startedAt: Date.now(),
      artifactId,
    }
    steps.push(writeStep)
    callbacks.onStepUpdate([...steps])
    await delay(420, signal)

    const diagnostics = validateMde(result.markdown)
    writeStep.status = 'done'
    writeStep.finishedAt = Date.now()
    writeStep.output = `Generated ${result.filename} (${diagnostics.length} diagnostics).`
    writeStep.snapshotMarkdown = result.markdown
    plan[1].done = true
    plan[2].done = true
    callbacks.onPlanUpdate([...plan])
    callbacks.onStepUpdate([...steps])
    callbacks.onArtifactUpdate({
      id: artifactId,
      title: result.title,
      filename: result.filename,
      category: result.category,
      markdown: result.markdown,
      updatedAt: Date.now(),
      diagnosticsCount: diagnostics.length,
    })
    callbacks.onSummaryUpdate(result.summary, false)
    return
  }

  // Handle context-aware follow-up refinements
  if (currentArtifact && isFollowupRefinement(prompt)) {
    const refinement = buildRefinementBlock(prompt)
    const plan: AgentPlanItem[] = [
      { id: 'plan-0', label: `Read active artifact (${currentArtifact.filename})`, done: false },
      { id: 'plan-1', label: `Append ${refinement.label}`, done: false },
      { id: 'plan-2', label: 'Validate MDE directives after update', done: false },
    ]
    callbacks.onPlanUpdate([...plan])

    const steps: AgentStep[] = []
    const stepDefs: Array<{ kind: AgentStep['kind']; title: string; detail: string; command: string; output: string }> = [
      {
        kind: 'analyze',
        title: 'Read active artifact context',
        detail: `Loaded ${currentArtifact.filename} (${currentArtifact.markdown.length} chars)`,
        command: `workspace.read ${currentArtifact.filename}`,
        output: `Loaded ${currentArtifact.filename} successfully.`,
      },
      {
        kind: 'write',
        title: `Patch artifact: ${refinement.label}`,
        detail: `Append new section into ${currentArtifact.filename}`,
        command: `workspace.patch ${currentArtifact.filename}`,
        output: `Appended ${refinement.block.length} chars cleanly.`,
      },
      {
        kind: 'validate',
        title: 'Validate MDE directives',
        detail: 'Run mde_validate after patching',
        command: `mcp.call mde-studio-mcp::mde_validate`,
        output: 'Validation complete.',
      },
    ]

    const updatedMd = `${currentArtifact.markdown.trimEnd()}\n${refinement.block.trimStart()}`

    for (let i = 0; i < stepDefs.length; i++) {
      const def = stepDefs[i]
      const step: AgentStep = {
        id: makeId('step'),
        kind: def.kind,
        title: def.title,
        detail: def.detail,
        command: def.command,
        status: 'running',
        startedAt: Date.now(),
        artifactId: currentArtifact.id,
      }
      steps.push(step)
      callbacks.onStepUpdate([...steps])
      await delay(380, signal)

      if (i === 1) {
        const diagnostics = validateMde(updatedMd)
        step.snapshotMarkdown = updatedMd
        callbacks.onArtifactUpdate({
          ...currentArtifact,
          markdown: updatedMd,
          updatedAt: Date.now(),
          diagnosticsCount: diagnostics.length,
        })
      }

      step.status = 'done'
      step.finishedAt = Date.now()
      step.output = def.output
      callbacks.onStepUpdate([...steps])
      plan[i].done = true
      callbacks.onPlanUpdate([...plan])
    }

    const summary = `Updated **${currentArtifact.filename}** with **${refinement.label}** :badge[Updated]{variant=accent}\n\nReview the changes in the **Workspace** panel on the right.`
    callbacks.onSummaryUpdate(summary, false)
    return
  }

  // Standard built-in autonomous scenario
  const scenario = matchBuiltinScenario(prompt, mode)
  const artifactId = makeId('art')

  const plan: AgentPlanItem[] = scenario.plan.map((label, idx) => ({
    id: `plan-${idx}`,
    label,
    done: false,
  }))
  callbacks.onPlanUpdate([...plan])

  const steps: AgentStep[] = []
  const fullMd = scenario.artifactMarkdown

  for (let i = 0; i < scenario.steps.length; i++) {
    const def = scenario.steps[i]
    const step: AgentStep = {
      id: makeId('step'),
      kind: def.kind,
      title: def.title,
      detail: def.detail,
      command: def.command,
      status: 'running',
      startedAt: Date.now(),
      artifactId,
    }
    steps.push(step)
    callbacks.onStepUpdate([...steps])

    await delay(440 + Math.min(i * 110, 280), signal)

    if (def.partialRatio) {
      const sliceLen = Math.floor(fullMd.length * def.partialRatio)
      const currentMd =
        def.partialRatio >= 1
          ? fullMd
          : fullMd.slice(0, sliceLen) + '\n\n*Generating remaining sections...*'
      const diagnostics = validateMde(currentMd)
      step.snapshotMarkdown = currentMd
      callbacks.onArtifactUpdate({
        id: artifactId,
        title: scenario.artifactTitle,
        filename: scenario.filename,
        category: scenario.category,
        markdown: currentMd,
        updatedAt: Date.now(),
        diagnosticsCount: diagnostics.length,
      })
    }

    if (def.kind === 'validate') {
      const mdeServer = findServer('mde-studio-mcp')
      if (mdeServer) {
        step.kind = 'mcp'
        step.mcpServer = mdeServer.name
        step.mcpTool = scenario.category === 'email' ? 'mde_compile_email' : 'mde_validate'
        step.command = `mcp.call mde-studio-mcp::${step.mcpTool}`
        const mcpRes = await executeMcpTool(
          mdeServer,
          step.mcpTool,
          { markdown: fullMd },
          { theme: 'light' },
          signal,
        )
        step.output = mcpRes.content
        if (!mcpRes.ok) step.status = 'error'
      }
    } else if (def.kind === 'analyze' && scenario.category === 'demo') {
      const dataServer = findServer('data-analytics-mcp')
      if (dataServer) {
        step.kind = 'mcp'
        step.mcpServer = dataServer.name
        step.mcpTool = 'calculate_financial_metrics'
        step.command = 'mcp.call data-analytics-mcp::calculate_financial_metrics'
        const mcpRes = await executeMcpTool(
          dataServer,
          'calculate_financial_metrics',
          { investment: 297000, returnAmount: 2160000, years: 1 },
          {},
          signal,
        )
        step.output = mcpRes.content
        if (!mcpRes.ok) step.status = 'error'
      }
    }

    if (step.status !== 'error') step.status = 'done'
    step.finishedAt = Date.now()
    if (!step.output) step.output = def.output
    callbacks.onStepUpdate([...steps])

    if (plan[i]) {
      plan[i].done = true
      callbacks.onPlanUpdate([...plan])
    }
  }

  for (const item of plan) item.done = true
  callbacks.onPlanUpdate([...plan])

  const words = scenario.assistantSummary.split(/(\s+)/)
  let acc = ''
  for (let i = 0; i < words.length; i += 3) {
    acc += words.slice(i, i + 3).join('')
    callbacks.onSummaryUpdate(acc, true)
    await delay(24, signal)
  }
  callbacks.onSummaryUpdate(scenario.assistantSummary, false)
}

function parseLlmResponse(
  raw: string,
  fallbackTitle: string,
): {
  summary: string
  artifactTitle: string
  filename: string
  category: Artifact['category']
  artifactMarkdown: string | null
} {
  const summaryMatch = raw.match(/<summary>([\s\S]*?)<\/summary>/i)
  const artifactMatch = raw.match(
    /<artifact(?:\s+([^>]*))?>([\s\S]*?)<\/artifact>/i,
  )

  let artifactTitle = fallbackTitle.slice(0, 60)
  let filename = 'agent-output.md'
  let category: Artifact['category'] = 'report'
  let artifactMarkdown: string | null = null

  if (artifactMatch) {
    const attrs = artifactMatch[1] || ''
    const titleAttr = attrs.match(/title="([^"]+)"/i)
    const fileAttr = attrs.match(/filename="([^"]+)"/i)
    const catAttr = attrs.match(/category="([^"]+)"/i)
    if (titleAttr) artifactTitle = titleAttr[1]
    if (fileAttr) filename = fileAttr[1]
    if (catAttr) {
      const c = catAttr[1] as Artifact['category']
      if (['dashboard', 'presentation', 'report', 'architecture', 'demo', 'email'].includes(c)) {
        category = c
      }
    }
    artifactMarkdown = artifactMatch[2].trim()
  }

  const summary = summaryMatch
    ? summaryMatch[1].trim()
    : artifactMarkdown
      ? 'Generated the MDE document. Review and edit it in the **Workspace** panel on the right.'
      : raw.trim()

  return { summary, artifactTitle, filename, category, artifactMarkdown }
}

function extractStreamingPreview(raw: string): { summaryDraft: string; artifactDraft: string | null } {
  const sOpen = raw.match(/<summary>/i)
  const sClose = raw.match(/<\/summary>/i)
  let summaryDraft = ''
  if (sOpen && sOpen.index !== undefined) {
    const start = sOpen.index + sOpen[0].length
    const end = sClose && sClose.index !== undefined ? sClose.index : raw.length
    summaryDraft = raw.slice(start, end).trim()
  } else if (!raw.includes('<artifact')) {
    summaryDraft = raw.trim()
  }

  const aOpen = raw.match(/<artifact[^>]*>/i)
  const aClose = raw.match(/<\/artifact>/i)
  let artifactDraft: string | null = null
  if (aOpen && aOpen.index !== undefined) {
    const start = aOpen.index + aOpen[0].length
    const end = aClose && aClose.index !== undefined ? aClose.index : raw.length
    artifactDraft = raw.slice(start, end).trim()
  }

  return { summaryDraft, artifactDraft }
}

async function streamOpenAiCompatible(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  onDelta: (fullText: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({ ...body, stream: true }),
  })
  if (!res.ok) {
    throw new Error(`LLM API Error (HTTP ${res.status}). Check provider settings.`)
  }

  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = await res.json()
    const text = data?.choices?.[0]?.message?.content || ''
    onDelta(text)
    return text
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      try {
        const json = JSON.parse(payload)
        const delta = json?.choices?.[0]?.delta?.content
        if (typeof delta === 'string') {
          full += delta
          onDelta(full)
        }
      } catch {
        // ignore partial SSE JSON
      }
    }
  }
  return full
}

async function streamGemini(
  model: string,
  apiKey: string,
  systemPrompt: string,
  contents: Array<{ role: string; parts: Array<{ text: string }> }>,
  onDelta: (fullText: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    signal,
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
    }),
  })
  if (!res.ok) {
    throw new Error(`Gemini API Error (HTTP ${res.status}). Check provider settings.`)
  }
  if (!res.body) return ''

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      try {
        const json = JSON.parse(payload)
        const parts = json?.candidates?.[0]?.content?.parts
        if (Array.isArray(parts)) {
          for (const p of parts) {
            if (typeof p?.text === 'string') {
              full += p.text
              onDelta(full)
            }
          }
        }
      } catch {
        // ignore partial SSE JSON
      }
    }
  }
  return full
}

async function runExternalLlmAgent(
  prompt: string,
  mode: AgentMode,
  settings: AgentSettings,
  context: AgentRunContext,
  callbacks: AgentRunCallbacks,
  signal?: AbortSignal,
) {
  const {
    currentArtifact,
    history = [],
    attachments = [],
    mcpServers = [],
    sessions = [],
  } = context
  const artifactId = currentArtifact?.id ?? makeId('art')
  const activeTools = getActiveMcpTools(mcpServers)
  const toolMap = new Map(activeTools.map((entry) => [entry.qualifiedName, entry]))
  const recalledFacts = mcpServers.some(s => s.id === 'workspace-memory-mcp' && s.enabled && s.status === 'connected')
    ? recallMemoryFacts(prompt)
    : []

  const effectiveSystemPrompt = settings.systemPrompt?.trim()
    ? `${MDE_AGENT_SYSTEM_PROMPT}\n\nAdditional User Instructions:\n${settings.systemPrompt.trim()}`
    : MDE_AGENT_SYSTEM_PROMPT

  const plan: AgentPlanItem[] = [
    {
      id: 'p-1',
      label: `Prepare MDE context & ${activeTools.length} MCP tools`,
      done: true,
    },
    {
      id: 'p-2',
      label: `Reason & invoke MCP tools (${settings.model || settings.provider})`,
      done: false,
    },
    {
      id: 'p-3',
      label: 'Validate MDE directives & update Workspace',
      done: false,
    },
  ]
  callbacks.onPlanUpdate([...plan])

  const steps: AgentStep[] = [
    {
      id: makeId('step'),
      kind: 'plan',
      title: 'Initialize Agent & MCP Registry',
      detail: `${activeTools.length} MCP tools ready · ${recalledFacts.length} memory fact(s) recalled`,
      command: `agent.init --provider ${settings.provider} --mcp-tools ${activeTools.length}`,
      output:
        activeTools.length > 0
          ? `Active MCP tools: ${activeTools.map((t) => `${t.server.id}::${t.tool.name}`).join(', ')}`
          : 'No MCP tools enabled.',
      status: 'done',
      startedAt: Date.now(),
      finishedAt: Date.now(),
    },
  ]
  callbacks.onStepUpdate([...steps])

  const memoryContext =
    recalledFacts.length > 0
      ? `[Workspace Memory Facts]\n${recalledFacts.map((f) => `- ${f.key}: ${f.value}`).join('\n')}\n\n`
      : ''

  const attachmentContext =
    attachments.length > 0
      ? `[Attached Files]\n${attachments
          .map((f) => `--- File: ${f.name} ---\n${f.content.slice(0, 5000)}`)
          .join('\n\n')}\n\n`
      : ''

  const artifactContext = currentArtifact
    ? `[Current Active Artifact: ${currentArtifact.filename} (${currentArtifact.category})]\n\`\`\`markdown\n${currentArtifact.markdown.slice(0, 6000)}\n\`\`\`\n\n`
    : ''

  const userTurnText = `${memoryContext}${attachmentContext}${artifactContext}[Mode: ${mode}]\n${prompt}`
  const recentHistory = history.slice(-8).filter((m) => m.content.trim().length > 0)

  let lastUiEmit = 0
  const handleStreamDelta = (fullText: string) => {
    const now = Date.now()
    if (now - lastUiEmit < 90) return
    lastUiEmit = now
    const { summaryDraft, artifactDraft } = extractStreamingPreview(fullText)
    if (summaryDraft) {
      callbacks.onSummaryUpdate(summaryDraft, true)
    }
    if (artifactDraft && artifactDraft.length > 20) {
      callbacks.onArtifactUpdate({
        id: artifactId,
        title: currentArtifact?.title ?? prompt.slice(0, 60),
        filename: currentArtifact?.filename ?? 'agent-output.md',
        category: mode === 'email' ? 'email' : currentArtifact?.category ?? 'report',
        markdown: artifactDraft,
        updatedAt: now,
      })
    }
  }

  let rawText = ''
  const MAX_TOOL_TURNS = 4

  if (settings.provider === 'gemini') {
    const model = settings.model || 'gemini-2.5-flash'
    const contents: Array<Record<string, unknown>> = [
      ...recentHistory.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: userTurnText }] },
    ]

    const geminiTools =
      activeTools.length > 0
        ? [
            {
              functionDeclarations: activeTools.map(({ qualifiedName, tool }) => ({
                name: qualifiedName,
                description: tool.description || tool.name,
                parameters: {
                  type: 'OBJECT',
                  properties: Object.fromEntries(
                    Object.entries(tool.inputSchema?.properties ?? {}).map(([k, v]) => [
                      k,
                      {
                        type: (v.type || 'string').toUpperCase(),
                        description: v.description || '',
                      },
                    ]),
                  ),
                },
              })),
            },
          ]
        : undefined

    // ReAct Tool-Calling Loop for Gemini
    if (geminiTools) {
      for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey },
            signal,
            body: JSON.stringify({
              system_instruction: { parts: [{ text: effectiveSystemPrompt }] },
              contents,
              tools: geminiTools,
            }),
          },
        )
        if (!res.ok) break
        const data = await res.json()
        const candidateParts: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }> =
          data?.candidates?.[0]?.content?.parts ?? []
        const fnCalls = candidateParts.filter((p) => p.functionCall)

        if (fnCalls.length === 0) {
          rawText = candidateParts.map((p) => p.text || '').join('\n')
          break
        }

        contents.push({ role: 'model', parts: candidateParts })
        const responseParts: Array<Record<string, unknown>> = []

        for (const callPart of fnCalls) {
          const fc = callPart.functionCall!
          const entry = toolMap.get(fc.name)
          const mcpStep: AgentStep = {
            id: makeId('step'),
            kind: 'mcp',
            title: entry ? `MCP: ${entry.tool.name}` : `Tool: ${fc.name}`,
            detail: entry ? `Server: ${entry.server.name}` : 'External tool call',
            command: `mcp.call ${entry ? `${entry.server.id}::${entry.tool.name}` : fc.name}`,
            mcpServer: entry?.server.name,
            mcpTool: entry?.tool.name ?? fc.name,
            status: 'running',
            startedAt: Date.now(),
          }
          steps.push(mcpStep)
          callbacks.onStepUpdate([...steps])

          const toolRes = entry
            ? await executeMcpTool(
                entry.server,
                entry.tool.name,
                fc.args ?? {},
                { activeArtifact: currentArtifact, sessions, theme: settings.theme },
                signal,
              )
            : { ok: false, content: `Tool ${fc.name} not found` }

          mcpStep.status = toolRes.ok ? 'done' : 'error'
          mcpStep.finishedAt = Date.now()
          mcpStep.output = toolRes.content
          callbacks.onStepUpdate([...steps])

          responseParts.push({
            functionResponse: {
              name: fc.name,
              response: { result: toolRes.content },
            },
          })
        }
        contents.push({ role: 'user', parts: responseParts })
      }
    }

    if (!rawText) {
      const streamStep: AgentStep = {
        id: makeId('step'),
        kind: 'write',
        title: 'Generate response & MDE artifact (Streaming)',
        detail: `Model: ${model}`,
        command: `gemini.stream --model ${model}`,
        status: 'running',
        startedAt: Date.now(),
        artifactId,
      }
      steps.push(streamStep)
      callbacks.onStepUpdate([...steps])
      rawText = await streamGemini(
        model,
        settings.apiKey,
        effectiveSystemPrompt,
        contents as Array<{ role: string; parts: Array<{ text: string }> }>,
        handleStreamDelta,
        signal,
      )
      streamStep.status = 'done'
      streamStep.finishedAt = Date.now()
      streamStep.output = `Streamed ${rawText.length} characters.`
      callbacks.onStepUpdate([...steps])
    }
  } else {
    const baseUrl =
      settings.provider === 'openai'
        ? 'https://api.openai.com/v1'
        : (settings.baseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '')
    const model = settings.model || (settings.provider === 'openai' ? 'gpt-4o-mini' : 'llama3.2')
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
    }

    const messages: Array<Record<string, unknown>> = [
      { role: 'system', content: effectiveSystemPrompt },
      ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: userTurnText },
    ]

    const openAiTools =
      activeTools.length > 0
        ? activeTools.map(({ qualifiedName, tool }) => ({
            type: 'function',
            function: {
              name: qualifiedName,
              description: tool.description || tool.name,
              parameters: tool.inputSchema,
            },
          }))
        : undefined

    // ReAct Tool-Calling Loop for OpenAI / Custom OpenAI-Compatible
    if (openAiTools) {
      for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify({ model, messages, tools: openAiTools, tool_choice: 'auto' }),
        })
        if (!res.ok) break // Fallback to plain streaming if model doesn't support tools
        const data = await res.json()
        const msg = data?.choices?.[0]?.message
        const toolCalls: Array<{ id: string; function: { name: string; arguments: string } }> =
          msg?.tool_calls ?? []

        if (toolCalls.length === 0) {
          rawText = msg?.content || ''
          break
        }

        messages.push(msg)

        for (const tc of toolCalls) {
          const entry = toolMap.get(tc.function.name)
          let parsedArgs: Record<string, unknown> = {}
          try {
            parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {}
          } catch {
            parsedArgs = {}
          }

          const mcpStep: AgentStep = {
            id: makeId('step'),
            kind: 'mcp',
            title: entry ? `MCP: ${entry.tool.name}` : `Tool: ${tc.function.name}`,
            detail: entry ? `Server: ${entry.server.name}` : 'External tool call',
            command: `mcp.call ${entry ? `${entry.server.id}::${entry.tool.name}` : tc.function.name}`,
            mcpServer: entry?.server.name,
            mcpTool: entry?.tool.name ?? tc.function.name,
            status: 'running',
            startedAt: Date.now(),
          }
          steps.push(mcpStep)
          callbacks.onStepUpdate([...steps])

          const toolRes = entry
            ? await executeMcpTool(
                entry.server,
                entry.tool.name,
                parsedArgs,
                { activeArtifact: currentArtifact, sessions, theme: settings.theme },
                signal,
              )
            : { ok: false, content: `Tool ${tc.function.name} not found` }

          mcpStep.status = toolRes.ok ? 'done' : 'error'
          mcpStep.finishedAt = Date.now()
          mcpStep.output = toolRes.content
          callbacks.onStepUpdate([...steps])

          messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: toolRes.content,
          })
        }
      }
    }

    if (!rawText) {
      const streamStep: AgentStep = {
        id: makeId('step'),
        kind: 'write',
        title: 'Generate response & MDE artifact (Streaming)',
        detail: `Model: ${model}`,
        command: `llm.stream --model ${model}`,
        status: 'running',
        startedAt: Date.now(),
        artifactId,
      }
      steps.push(streamStep)
      callbacks.onStepUpdate([...steps])

      rawText = await streamOpenAiCompatible(
        `${baseUrl}/chat/completions`,
        headers,
        { model, messages },
        handleStreamDelta,
        signal,
      )
      streamStep.status = 'done'
      streamStep.finishedAt = Date.now()
      streamStep.output = `Streamed ${rawText.length} characters.`
      callbacks.onStepUpdate([...steps])
    }
  }

  if (!rawText.trim()) throw new Error('The model returned an empty response.')
  const parsed = parseLlmResponse(rawText, prompt)
  plan[1].done = true
  callbacks.onPlanUpdate([...plan])

  if (parsed.artifactMarkdown) {
    const diagnostics = validateMde(parsed.artifactMarkdown)

    const validateStep: AgentStep = {
      id: makeId('step'),
      kind: 'mcp',
      title: 'Validate artifact via MDE Studio MCP',
      detail: `Found ${diagnostics.length} diagnostic(s) in ${parsed.filename}`,
      command: `mcp.call mde-studio-mcp::mde_validate`,
      mcpServer: 'MDE Studio Server',
      mcpTool: 'mde_validate',
      output:
        diagnostics.length === 0
          ? 'Validation passed: 0 directive issues.'
          : diagnostics.map((d) => `Line ${d.line}: [${d.code}] ${d.message}`).join('\n'),
      status: 'done',
      startedAt: Date.now(),
      finishedAt: Date.now(),
      artifactId,
      snapshotMarkdown: parsed.artifactMarkdown,
    }
    steps.push(validateStep)

    callbacks.onArtifactUpdate({
      id: artifactId,
      title: parsed.artifactTitle,
      filename: parsed.filename,
      category: parsed.category,
      markdown: parsed.artifactMarkdown,
      updatedAt: Date.now(),
      diagnosticsCount: diagnostics.length,
    })
  }

  plan[2].done = true
  callbacks.onPlanUpdate([...plan])
  callbacks.onStepUpdate([...steps])
  callbacks.onSummaryUpdate(parsed.summary, false)
}

export async function testLlmConnection(
  settings: AgentSettings,
): Promise<{ ok: boolean; message: string }> {
  if (settings.provider === 'builtin') {
    return { ok: true, message: 'Built-in Autonomous Engine is ready with no API key required.' }
  }

  try {
    if (settings.provider === 'gemini') {
      if (!settings.apiKey.trim()) {
        return { ok: false, message: 'Please enter a Gemini API key first.' }
      }
      const model = settings.model || 'gemini-2.5-flash'
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }] }),
      })
      if (!res.ok) {
        return { ok: false, message: `Connection failed (HTTP ${res.status}).` }
      }
      return { ok: true, message: `Connected to Gemini (${model}) successfully.` }
    }

    const baseUrl =
      settings.provider === 'openai'
        ? 'https://api.openai.com/v1'
        : (settings.baseUrl || 'http://localhost:11434/v1').replace(/\/+$/, '')
    const model = settings.model || (settings.provider === 'openai' ? 'gpt-4o-mini' : 'llama3.2')

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model,
        max_tokens: 8,
        messages: [{ role: 'user', content: 'Reply OK' }],
      }),
    })
    if (!res.ok) {
      return { ok: false, message: `Connection failed (HTTP ${res.status}).` }
    }
    return { ok: true, message: `Connected to ${model} successfully.` }
  } catch (err) {
    return {
      ok: false,
      message: `Network error: ${err instanceof Error ? err.message : 'Unknown error'}`,
    }
  }
}

export async function runAgentTask(
  prompt: string,
  mode: AgentMode,
  settings: AgentSettings,
  callbacks: AgentRunCallbacks,
  signal?: AbortSignal,
  context: AgentRunContext = {},
): Promise<void> {
  if (settings.provider !== 'builtin') {
    if (settings.provider !== 'custom' && !settings.apiKey.trim()) {
      throw new Error('Enter your API key in Settings or select the built-in provider.')
    }
    await runExternalLlmAgent(prompt, mode, settings, context, callbacks, signal)
  } else {
    await runBuiltinAgent(prompt, mode, context, callbacks, signal)
  }
}
