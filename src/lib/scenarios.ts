import type { AgentMode, Artifact } from '../types'

export interface StarterTask {
  id: string
  badge: string
  title: string
  subtitle: string
  prompt: string
  mode: AgentMode
  icon: 'bar-chart' | 'presentation' | 'layers' | 'sparkles' | 'mail'
}

export const STARTER_TASKS: StarterTask[] = [
  {
    id: 'sales-dashboard',
    badge: 'Dashboard',
    title: 'Q4 Sales Analysis & Executive Dashboard',
    subtitle: '4 sparkline KPIs, Combo/Gauge/Donut/Stacked charts & searchable table',
    prompt: 'Analyze Q4 sales performance and build an interactive Executive Dashboard with KPI sparklines, target comparisons, regional breakdown, and an action checklist.',
    mode: 'dashboard',
    icon: 'bar-chart',
  },
  {
    id: 'launch-deck',
    badge: 'Slides',
    title: 'AI Workspace Product Launch Deck',
    subtitle: '5-slide 16:9 presentation with charts, timeline & speaker notes',
    prompt: 'Create a 5-slide executive product launch presentation for an AI Workspace platform including beta trial results, a 6-week roadmap timeline, and speaker notes.',
    mode: 'presentation',
    icon: 'presentation',
  },
  {
    id: 'system-arch',
    badge: 'Architecture',
    title: 'Multi-Agent Backend & API Spec',
    subtitle: 'Mermaid diagram, Flow pipeline, multi-language code tabs & deploy steps',
    prompt: 'Design a scalable Multi-Agent Backend architecture with a Mermaid diagram, execution pipeline flow, TypeScript/Python/cURL API tabs, and deployment steps.',
    mode: 'research',
    icon: 'layers',
  },
  {
    id: 'roi-demo',
    badge: 'Interactive Demo',
    title: 'Interactive ROI Calculator Sandbox',
    subtitle: 'Runnable HTML/JS simulator with KaTeX math formulas & metrics',
    prompt: 'Build an interactive ROI calculator demo that runs directly in the workspace with live sliders, KaTeX formulas, and key impact metrics.',
    mode: 'demo',
    icon: 'sparkles',
  },
  {
    id: 'release-email',
    badge: 'Email / MJML',
    title: 'Product Release Announcement Email',
    subtitle: 'Responsive MJML & HTML email with hero, CTA, cards & accordion tabs',
    prompt: 'Draft a product release announcement email for v2.0 with a hero banner, CTA button, feature cards, and MJML/HTML export readiness.',
    mode: 'email',
    icon: 'mail',
  },
]

export interface BuiltinScenario {
  category: Artifact['category']
  artifactTitle: string
  filename: string
  plan: string[]
  steps: Array<{
    kind: 'plan' | 'search' | 'analyze' | 'write' | 'validate' | 'preview'
    title: string
    detail: string
    command: string
    output: string
    partialRatio?: number
  }>
  artifactMarkdown: string
  assistantSummary: string
}

const DASHBOARD_MARKDOWN = `# Executive Sales & Growth Dashboard

:badge[Live MDE Report]{variant=accent} :badge[Q4 FY2026]{variant=muted}

::::: dashboard {title="Weekly Performance Overview" description="Cross-channel revenue, order volume, and monthly target tracking" columns=4}
:::: kpi {label="Net Revenue" value="$248,600" change="+14.8%" tone=positive description="vs. last week"}

\`\`\`chart
{
  "type": "sparkline",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "values": [27, 31, 29, 37, 34, 43, 47.6]
}
\`\`\`

::::

:::: kpi {label="Total Orders" value="3,842" change="+9.6%" tone=positive description="Web Direct + Enterprise"}

\`\`\`chart
{
  "type": "sparkline",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "values": [430, 510, 485, 560, 540, 635, 682]
}
\`\`\`

::::

:::: kpi {label="Return Rate" value="1.8%" change="-0.4 pts" tone=positive description="Improved 3 weeks straight"}

\`\`\`chart
{
  "type": "sparkline",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "values": [2.4, 2.3, 2.1, 2.0, 1.9, 1.8, 1.8]
}
\`\`\`

::::

:::: kpi {label="Avg. Order Value" value="$194" change="+4.7%" tone=positive description="Per completed order"}

\`\`\`chart
{
  "type": "sparkline",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "values": [178, 184, 182, 191, 193, 196, 204]
}
\`\`\`

::::

:::: panel {title="Daily Revenue vs. Target" description="Actual revenue vs. target in USD thousands (7-day window)" span=4}

\`\`\`chart
{
  "type": "combo",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  "yLabel": "USD (k)",
  "series": [
    {"name": "Actual", "type": "bar", "values": [27, 31, 29, 37, 34, 43, 47.6]},
    {"name": "Target", "type": "line", "values": [29, 30, 31, 34, 35, 40, 42]}
  ]
}
\`\`\`

::::

:::: panel {title="Monthly Goal Progress" description="Cumulative attainment vs. 80% benchmark" span=2}

\`\`\`chart
{
  "type": "gauge",
  "value": 84,
  "min": 0,
  "max": 100,
  "target": 80
}
\`\`\`

::::

:::: panel {title="Revenue Share by Channel" description="Percentage split across primary channels" span=2}

\`\`\`chart
{
  "type": "donut",
  "labels": ["Web Direct", "Enterprise", "Partner"],
  "values": [49, 34, 17]
}
\`\`\`

::::

:::: panel {title="Weekly Orders by Channel" span=2}

\`\`\`chart
{
  "type": "stacked-bar",
  "labels": ["Week 1", "Week 2", "Week 3", "Week 4"],
  "series": [
    {"name": "Web Direct", "values": [1820, 1980, 2140, 2410]},
    {"name": "Enterprise", "values": [1240, 1350, 1490, 1680]},
    {"name": "Partner", "values": [680, 720, 790, 860]}
  ]
}
\`\`\`

::::

:::: panel {title="Top Product Categories" span=2}

\`\`\`chart
{
  "type": "horizontal-bar",
  "labels": ["AI Suite Pro", "Team Workspace", "API Credits", "Analytics Add-on"],
  "series": [{"name": "Orders", "values": [1420, 1180, 790, 452]}]
}
\`\`\`

::::
:::::

## Regional Performance Summary

| Region | Revenue (USD) | Growth (MoM) | Conversion | Status |
| --- | ---: | ---: | ---: | --- |
| North America | $118,400 | +16.2% | 4.8% | Exceeding |
| Europe (EMEA) | $54,200 | +13.5% | 4.1% | Exceeding |
| Asia-Pacific | $41,800 | +19.1% | 3.9% | High Growth |
| Latin America | $21,600 | +11.0% | 3.7% | On Track |
| Middle East | $12,600 | +8.4% | 3.4% | Watch |

::: callout {type=tip title="Agent Strategic Recommendation"}
**Web Direct** and **Enterprise** accelerated sharply from Thursday through Sunday. Increase weekend acquisition spend on *AI Suite Pro* and expand partner enablement in **Asia-Pacific**, which leads all regions at **+19.1% MoM**.
:::

## Next Action Items (Interactive Checklist)

- [x] Aggregate and verify cross-channel sales metrics
- [x] Build executive KPI sparklines and target comparison charts
- [ ] Approve weekend campaign budget for AI Suite Pro
- [ ] Schedule APAC partner expansion sync before Friday
`

const PRESENTATION_MARKDOWN = `# AI Workspace Launch Deck

:::::: presentation {title="AI Workspace 2026 — Executive Launch Plan" theme=ocean ratio=16:9}

::::: slide {layout=cover title="AI Workspace 2026" subtitle="Turn every prompt into an interactive, shippable deliverable in one click"}

Executive Launch Plan & Success Metrics · Product Strategy Team

:::: speaker-notes
Open by framing the core productivity gap: teams constantly copy-paste between AI chats, docs, slide tools, and BI dashboards, losing hours to manual formatting.
::::
:::::

::::: slide {layout=split title="The Problem & Our Solution"}

:::: slide-column

### Current Friction

- AI outputs are plain text that require manual reformatting
- No live interactive canvas for charts, slides, or demos
- Exporting to HTML, presentations, or email means rebuilding from scratch
::::

:::: slide-column

### What MDE Agent Delivers

- **Autonomous ReAct Agent** plans, calls MCP tools, and verifies outputs
- **Live MDE Studio** renders dashboards, 16:9 slides, and sandboxes live
- **Multi-Format Export** ships \`.md\`, standalone \`.html\`, and \`.mjml\` email in one click
::::

:::: speaker-notes
Highlight the cycle-time reduction: going from raw prompt to board-ready deliverable drops from 2 hours to under 5 minutes.
::::
:::::

::::: slide {layout=visual title="Beta Cohort Trial Results"}

:::: slide-column
**87% of beta users** generated a complete interactive dashboard or slide deck within their **first 5 minutes** without writing code.

Average satisfaction reached **4.8 / 5.0** across the latest trial round.
::::

:::: slide-column

\`\`\`chart
{
  "type": "bar",
  "title": "First-Try Completion Rate (%)",
  "labels": ["Round 1", "Round 2", "Round 3"],
  "series": [{"name": "Completion Rate (%)", "values": [58, 74, 87]}]
}
\`\`\`

::::

:::: speaker-notes
Walk through the steady climb from 58% to 87% driven by automated MDE directive validation and MCP tool integration.
::::
:::::

::::: slide {layout=content title="6-Week Delivery Roadmap"}

:::: timeline {label="Launch Milestones"}
::: milestone {title="Weeks 1–2: Internal Alpha" date="Week 1-2"}
Roll out to Product, Data, and Marketing teams with built-in MCP servers.
:::
::: milestone {title="Weeks 3–4: Performance & Security Hardening" date="Week 3-4"}
Add role-based access, audit logs, and external MCP sandbox policies.
:::
::: milestone {title="Weeks 5–6: Public Launch & Onboarding" date="Week 5-6"}
Launch generally with curated templates for dashboards, decks, and emails.
:::
::::

:::: speaker-notes
Confirm milestone owners and sign-off criteria before opening the floor.
::::
:::::

::::: slide {layout=section tone=contrast title="Decisions Needed Today" subtitle="Approve Alpha scope, infrastructure budget, and public launch target date"}

:::: speaker-notes
Leave 10 minutes for Q&A and confirm executive sponsors for each workstream.
::::
:::::
::::::

::: callout {type=info title="How to Present"}
Use the slide navigation controls above to step through slides, toggle **Fullscreen** mode, or open **Speaker Notes**.
:::
`

const ARCHITECTURE_MARKDOWN = `# Multi-Agent Backend & API Architecture

:badge[Architecture Spec]{variant=accent} :badge[v2.4]{variant=muted}

::: hero {eyebrow="SYSTEM DESIGN"}
## Scalable Autonomous Agent & MCP Orchestration

Reference backend architecture for running multi-step AI Agents with real-time SSE streaming, MCP tool sandboxing, and MDE document compilation.
:::

## 1. Agent Execution Pipeline

\`\`\`flow
User Prompt -> Task Planner -> MCP Tool Router -> MDE Validator -> Live Workspace
\`\`\`

## 2. System Architecture Diagram

\`\`\`mermaid
flowchart LR
  Client[Web Workspace UI] -->|SSE Stream| Gateway[API Gateway]
  Gateway --> Orchestrator[ReAct Agent Orchestrator]
  Orchestrator --> LLM[LLM Provider OpenAI / Gemini]
  Orchestrator --> MCP[MCP Tool Hub Built-in & External]
  MCP --> Storage[(Session & Memory Store)]
  Orchestrator -->|MDE Markdown| Renderer[MDE Engine & Validator]
  Renderer --> Client
\`\`\`

## 3. API Integration Examples

:::: tabs {label="API Integration Examples"}
::: tab {title="TypeScript"}
\`\`\`ts
const response = await fetch('/api/v1/agent/tasks', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: \`Bearer \${process.env.AGENT_API_KEY}\`,
  },
  body: JSON.stringify({
    prompt: 'Analyze Q4 sales and generate an Executive Dashboard',
    mode: 'dashboard',
    stream: true,
  }),
})

for await (const chunk of response.body!) {
  console.log(new TextDecoder().decode(chunk))
}
\`\`\`
:::
::: tab {title="Python"}
\`\`\`python
import httpx

with httpx.stream(
    "POST",
    "https://api.example.com/v1/agent/tasks",
    headers={"Authorization": "Bearer YOUR_API_KEY"},
    json={"prompt": "Analyze Q4 sales and generate an Executive Dashboard", "stream": True},
) as r:
    for line in r.iter_lines():
        print(line)
\`\`\`
:::
::: tab {title="cURL"}
\`\`\`sh
curl -N -X POST https://api.example.com/v1/agent/tasks \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"prompt":"Analyze Q4 sales and generate an Executive Dashboard","stream":true}'
\`\`\`
:::
::::

## 4. Production Deployment Steps

:::: steps {label="Deployment Checklist"}
::: step {title="Configure Environment & Secret Keys"}
Set \`LLM_API_KEY\`, \`MCP_AUTH_TOKEN\`, and enforce per-tenant rate limits at the API Gateway.
:::
::: step {title="Validate MDE Directive Schemas"}
Run \`engine.validate(source)\` via \`mde-studio-mcp\` before persisting or streaming artifacts to clients.
:::
::: step {title="Enable Observability & Alerting"}
Track per-tool MCP latency, token consumption, and stream error rates in centralized telemetry.
:::
::::

## 5. Pre-Launch Verification Checklist

- [x] Finalize execution pipeline and MCP sandbox boundaries
- [x] Publish TypeScript, Python, and cURL integration snippets
- [ ] Run load test at 200 concurrent SSE streams
- [ ] Enable automated backups for Workspace & Memory store
`

const DEMO_MARKDOWN = `# Interactive ROI & Productivity Calculator

:badge[Interactive Sandbox]{variant=accent} :badge[KaTeX Math]{variant=muted}

Estimate the financial impact of deploying **MDE Agent Workspace** across your organization. Adjust team size, weekly hours saved, and hourly rate in the live simulator below.

## 1. Financial Model Formulas

Annual savings ($S_{\\text{annual}}$) and return on investment ($\\text{ROI}$) are calculated as:

$$
S_{\\text{annual}} = N_{\\text{users}} \\times H_{\\text{saved/week}} \\times 48 \\times R_{\\text{hourly}}
$$

$$
\\text{ROI}(\\%) = \\frac{S_{\\text{annual}} - C_{\\text{platform}}}{C_{\\text{platform}}} \\times 100
$$

## 2. Live Interactive Simulator

::: demo {title="ROI Calculator — Click Run demo to simulate live"}
\`\`\`html
<div style="font-family: Inter, system-ui, sans-serif; padding: 20px; max-width: 560px; margin: 0 auto; color: #18181b;">
  <h3 style="margin: 0 0 14px; font-size: 18px; color: #0f766e;">AI Agent ROI Simulator</h3>

  <div style="display: grid; gap: 12px; margin-bottom: 18px;">
    <label style="display: grid; gap: 4px; font-size: 13px; font-weight: 600;">
      Active Team Members: <span id="uVal" style="color:#0d9488;">25</span>
      <input id="users" type="range" min="5" max="200" value="25" />
    </label>

    <label style="display: grid; gap: 4px; font-size: 13px; font-weight: 600;">
      Hours Saved per Person / Week: <span id="hVal" style="color:#0d9488;">4</span>
      <input id="hours" type="range" min="1" max="15" value="4" />
    </label>

    <label style="display: grid; gap: 4px; font-size: 13px; font-weight: 600;">
      Blended Hourly Rate (USD): <span id="rVal" style="color:#0d9488;">$65</span>
      <input id="rate" type="range" min="25" max="200" step="5" value="65" />
    </label>
  </div>

  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
    <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 10px; padding: 12px;">
      <div style="font-size: 12px; color: #115e59;">Annual Savings</div>
      <div id="savings" style="font-size: 22px; font-weight: 700; color: #0f766e; margin-top: 4px;">$0</div>
    </div>
    <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px;">
      <div style="font-size: 12px; color: #475569;">Estimated ROI</div>
      <div id="roi" style="font-size: 22px; font-weight: 700; color: #0f172a; margin-top: 4px;">0%</div>
    </div>
  </div>
</div>

<script>
  const users = document.getElementById('users');
  const hours = document.getElementById('hours');
  const rate = document.getElementById('rate');

  function calc() {
    const u = Number(users.value);
    const h = Number(hours.value);
    const r = Number(rate.value);
    document.getElementById('uVal').textContent = u;
    document.getElementById('hVal').textContent = h;
    document.getElementById('rVal').textContent = '$' + r.toLocaleString();

    const annualSavings = u * h * 48 * r;
    const platformCost = u * 30 * 12;
    const roi = Math.round(((annualSavings - platformCost) / platformCost) * 100);

    document.getElementById('savings').textContent = '$' + annualSavings.toLocaleString();
    document.getElementById('roi').textContent = roi.toLocaleString() + '%';
  }

  users.addEventListener('input', calc);
  hours.addEventListener('input', calc);
  rate.addEventListener('input', calc);
  calc();
</script>
\`\`\`
:::

::: grid {columns=3}
::: metric {label="Payback Period" value="< 2 months"}
:::
::: metric {label="Hours Reclaimed / Yr" value="4,800 hrs"}
:::
::: metric {label="Schema Accuracy" value="99.2%"}
:::
:::
`

const EMAIL_MARKDOWN = `---
title: Introducing MDE Agent 2.0 — Autonomous AI Workspace
preview: Generate interactive dashboards, slide decks, and ready-to-send emails from a single prompt.
webUrl: https://example.com/releases/v2
---

::: hero {eyebrow="MDE AGENT  /  RELEASE 2.0"}
# Introducing MDE Agent 2.0

Empower your team with an **Autonomous AI Workspace** that turns complex requests into live dashboards, slide decks, architecture specs, and responsive emails.
:::

Hi team,

We are excited to announce **MDE Agent 2.0**, featuring built-in & external **Model Context Protocol (MCP)** tool calling, live streaming previews, and one-click multi-format export.

::: button {title="Open Workspace Now" href="https://example.com/releases/v2"}
:::

## Highlights in Version 2.0

::: card {title="Live MDE Studio"}
Watch the agent plan, invoke MCP tools, validate directives, and render interactive documents in real time.
:::

::: card {title="Interactive Dashboards & Slides"}
Ship 13+ chart types, executive KPI sparklines, and 16:9 presentation decks with built-in speaker notes.
:::

::: card {title="One-Click Multi-Format Export"}
Export the exact same source as Markdown, Standalone HTML, or compiled MJML responsive email.
:::

:::: tabs {label="What’s New by Team"}
::: tab {title="Product & Analytics"}
Upload CSV datasets or prompt for KPI dashboards with searchable, sortable tables and live charts.
:::
::: tab {title="Engineering"}
Connect external MCP servers via Streamable HTTP, generate Mermaid specs, and run sandboxed HTML/JS demos.
:::
::::

::: callout {type=tip title="Available Immediately"}
All workspaces can switch to v2.0 today with zero migration required. Read the full [Release Guide](https://example.com/releases/v2/guide).
:::

Thanks for building with us,\x20\x20
**The MDE Agent Team**

---

You are receiving this email because you subscribed to product updates · [Manage preferences](https://example.com/email/preferences) · [Unsubscribe](https://example.com/email/unsubscribe)
`

function buildDynamicScenario(prompt: string, mode: AgentMode): BuiltinScenario {
  const cleanTopic = prompt.trim().slice(0, 72) || 'Analysis & Action Plan'
  const slug =
    cleanTopic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'agent-deliverable'

  const category: Artifact['category'] =
    mode === 'dashboard'
      ? 'dashboard'
      : mode === 'presentation'
        ? 'presentation'
        : mode === 'demo'
          ? 'demo'
          : mode === 'email'
            ? 'email'
            : 'report'

  const artifactMarkdown = `# ${cleanTopic}

:badge[MDE Agent Deliverable]{variant=accent} :badge[Mode: ${mode}]{variant=muted}

::: hero {eyebrow="AUTONOMOUS SYNTHESIS"}
## Executive Summary & Action Plan

Structured deliverable synthesized and validated automatically for: **${cleanTopic}**
:::

## 1. Execution Flow

\`\`\`flow
Define Scope -> Analyze Context -> Design Solution -> Validate Quality -> Ship Deliverable
\`\`\`

## 2. Key Target Metrics

::: grid {columns=3}
::: metric {label="Readiness" value="100%"}
:::
::: metric {label="Execution Phases" value="3 Phases"}
:::
::: metric {label="Priority" value="High"}
:::
:::

## 3. Detailed Implementation Plan

:::: steps {label="Action Plan"}
::: step {title="Phase 1: Scope & Baseline Discovery"}
Define primary objectives, stakeholders, and measurable KPIs before execution begins.
:::
::: step {title="Phase 2: Build & Prototype"}
Implement the core deliverable, validate edge cases in a sandbox, and collect feedback.
:::
::: step {title="Phase 3: Verify, Refine & Launch"}
Audit all details, validate schemas, and export deliverables for team distribution.
:::
::::

## 4. Projected Progress Trend

\`\`\`chart
{
  "type": "area",
  "title": "Cumulative Completion Trajectory (%)",
  "labels": ["Week 1", "Week 2", "Week 3", "Week 4", "Week 5"],
  "series": [
    {"name": "Progress", "values": [20, 42, 68, 86, 100]}
  ]
}
\`\`\`

## 5. Interactive Verification Checklist

- [x] Analyze prompt scope and structure MDE document
- [x] Generate workflow diagram and progress chart
- [ ] Review and tailor metrics to your real production data
- [ ] Export as \`.md\` or \`.html\` to share with stakeholders

::: callout {type=note title="Continue Iterating"}
Switch to the **Source** tab to edit Markdown directly, click a follow-up chip below the chat, or connect your OpenAI / Gemini API key in **Settings** for full LLM synthesis.
:::
`

  return {
    category,
    artifactTitle: cleanTopic,
    filename: `${slug}.md`,
    plan: [
      'Analyze request scope and deliverable structure',
      'Synthesize execution phases and core KPIs',
      'Author interactive MDE document with diagrams and charts',
      'Validate directives via MDE Studio MCP',
    ],
    steps: [
      {
        kind: 'plan',
        title: 'Plan execution workflow',
        detail: `Define deliverables for "${cleanTopic}"`,
        command: 'agent.plan --mode ' + mode,
        output: 'Created 4-step plan with MDE UI blocks: hero, flow, grid, metric, steps, chart, checklist.',
      },
      {
        kind: 'analyze',
        title: 'Structure insights & milestones',
        detail: 'Organize phases, KPIs, and projected completion curve',
        command: 'agent.synthesize --format mde-markdown',
        output: 'Structured 5 sections with milestones and target metrics.',
        partialRatio: 0.45,
      },
      {
        kind: 'write',
        title: 'Write MDE artifact',
        detail: `Save interactive deliverable to ${slug}.md`,
        command: `workspace.write ${slug}.md`,
        output: `Wrote ${artifactMarkdown.length} bytes to ${slug}.md`,
        partialRatio: 1,
      },
      {
        kind: 'validate',
        title: 'Validate MDE directives',
        detail: 'Run mde_validate via MDE Studio MCP',
        command: `mcp.call mde-studio-mcp::mde_validate`,
        output: 'Validation passed: 0 directive issues found.',
        partialRatio: 1,
      },
    ],
    artifactMarkdown,
    assistantSummary: `Completed the interactive deliverable for **"${cleanTopic}"** :badge[Ready]{variant=accent}

### Included in Live Workspace
- **Execution Flow & KPI Grid** outlining scope and readiness targets
- **3-Phase Implementation Plan** with an interactive verification checklist
- **Progress Trajectory Chart** ready to inspect or export

Review and edit it directly in the **Workspace** panel on the right, or ask me to add an FAQ, comparison table, or chart.`,
  }
}

export function matchBuiltinScenario(prompt: string, mode: AgentMode): BuiltinScenario {
  if (mode === 'auto') {
    if (/สไลด์|นำเสนอ|\b(slides?|presentation|deck)\b/i.test(prompt)) mode = 'presentation'
    else if (/อีเมล|จดหมายข่าว|\b(email|mjml|newsletter)\b/i.test(prompt)) mode = 'email'
  }
  const lower = mode === 'auto' ? prompt.toLowerCase() : mode === 'research' ? 'architecture' : ''

  if (
    mode === 'dashboard' ||
    /แดชบอร์ด|ยอดขาย|รายได้|dashboard|sales|kpi|quarter|q[1-4]|revenue|analytics/.test(lower)
  ) {
    return {
      category: 'dashboard',
      artifactTitle: 'Executive Sales & Growth Dashboard',
      filename: 'executive-sales-dashboard.md',
      plan: [
        'Analyze revenue, order volume, return rate, and AOV metrics',
        'Design a 4-column KPI sparkline grid with Combo, Gauge, Donut & Stacked charts',
        'Compile regional breakdown table and strategic recommendations',
        'Validate dashboard directives via MDE Studio MCP',
      ],
      steps: [
        {
          kind: 'plan',
          title: 'Plan Executive Dashboard layout',
          detail: 'Configure 4 sparkline KPIs and 5 analytical chart panels',
          command: 'agent.plan --template executive-dashboard',
          output: 'Plan locked: 4 KPI sparklines, Combo, Gauge, Donut, Stacked Bar, Horizontal Bar, and Regional Table.',
        },
        {
          kind: 'analyze',
          title: 'Process sales & channel metrics',
          detail: 'Compute MoM growth, AOV, and channel distribution',
          command: 'data.analyze --source q4_sales_metrics.json',
          output: 'Net Revenue: $248,600 (+14.8%)\nOrders: 3,842 (+9.6%)\nMonthly Goal Progress: 84% (Benchmark: 80%)',
          partialRatio: 0.42,
        },
        {
          kind: 'write',
          title: 'Generate MDE Interactive Dashboard',
          detail: 'Write executive-sales-dashboard.md with charts and searchable table',
          command: 'workspace.write executive-sales-dashboard.md',
          output: 'Generated symmetrical MDE dashboard with 9 interactive charts and regional table.',
          partialRatio: 1,
        },
        {
          kind: 'validate',
          title: 'Validate directives with MDE Studio MCP',
          detail: 'Verify dashboard, kpi, panel, and chart JSON schemas',
          command: 'mcp.call mde-studio-mcp::mde_validate',
          output: '0 issues detected. All chart schemas and nested directives verified.',
          partialRatio: 1,
        },
      ],
      artifactMarkdown: DASHBOARD_MARKDOWN,
      assistantSummary: `Your **Executive Sales & Growth Dashboard** is ready :badge[0 Errors]{variant=accent}

### Key Analytical Takeaways
- **Net Revenue reached $248,600 (+14.8%)**, surpassing the monthly goal pace at **84%** (vs. 80% benchmark)
- **Web Direct (49%) & Enterprise (34%)** drove weekend momentum, led by *AI Suite Pro* with **1,420 orders**
- **Asia-Pacific** posted the fastest regional expansion at **+19.1% MoM**

Explore the interactive charts, searchable regional table, and checklist in the **Workspace** panel on the right.`,
    }
  }

  if (
    mode === 'presentation' ||
    /slide|presentation|deck|pitch|keynote/.test(lower)
  ) {
    return {
      category: 'presentation',
      artifactTitle: 'AI Workspace Launch Deck',
      filename: 'ai-workspace-launch-deck.md',
      plan: [
        'Outline 5 executive slides (Cover, Problem/Solution, Beta Results, Roadmap, Decisions)',
        'Embed beta trial completion bar chart',
        'Add 6-week milestone timeline and speaker notes per slide',
        'Validate presentation directives via MDE Studio MCP',
      ],
      steps: [
        {
          kind: 'plan',
          title: 'Outline 5-slide launch deck',
          detail: 'Configure 16:9 layouts (cover, split, visual, content, section)',
          command: 'agent.plan --format presentation --slides 5',
          output: 'Outline created: 5 slides with ocean presentation theme and speaker notes.',
        },
        {
          kind: 'write',
          title: 'Author slides, chart & timeline',
          detail: 'Write ai-workspace-launch-deck.md with speaker notes',
          command: 'workspace.write ai-workspace-launch-deck.md',
          output: 'Rendered 5 interactive slides + embedded bar chart + 3-phase timeline.',
          partialRatio: 1,
        },
        {
          kind: 'validate',
          title: 'Validate deck via MDE Studio MCP',
          detail: 'Check presentation, slide-column, and speaker-notes blocks',
          command: 'mcp.call mde-studio-mcp::mde_validate',
          output: 'Presentation deck validated cleanly (0 warnings).',
          partialRatio: 1,
        },
      ],
      artifactMarkdown: PRESENTATION_MARKDOWN,
      assistantSummary: `Created the **AI Workspace Launch Deck (5 Slides)** :badge[16:9 Ready]{variant=accent}

- **Slides 1–2**: Title cover and Problem vs. Solution split layout
- **Slide 3**: Beta cohort results (87% first-try completion) with embedded bar chart
- **Slides 4–5**: 6-week delivery timeline and executive decision slide with **Speaker Notes** on every slide

Use the slide controls or launch **Fullscreen** presentation mode in the **Workspace** panel.`,
    }
  }

  if (/สถาปัตยกรรม|architecture|api|microservice|backend|mermaid|deploy|code|spec/.test(lower)) {
    return {
      category: 'architecture',
      artifactTitle: 'Multi-Agent Backend & API Spec',
      filename: 'multi-agent-architecture.md',
      plan: [
        'Design execution pipeline flow and Mermaid system diagram',
        'Write multi-language API examples (TypeScript, Python, cURL)',
        'Document production deployment steps and verification checklist',
        'Validate MDE document via MDE Studio MCP',
      ],
      steps: [
        {
          kind: 'plan',
          title: 'Define system architecture scope',
          detail: 'Map Gateway, Orchestrator, MCP Hub, and MDE Renderer layers',
          command: 'agent.plan --type architecture-spec',
          output: 'Defined 5-layer agent backend architecture with SSE streaming.',
        },
        {
          kind: 'write',
          title: 'Author diagrams & API reference',
          detail: 'Write multi-agent-architecture.md with Mermaid, Flow & Code Tabs',
          command: 'workspace.write multi-agent-architecture.md',
          output: 'Written Mermaid flowchart, Flow pipeline, 3-language API tabs, and deployment steps.',
          partialRatio: 1,
        },
        {
          kind: 'validate',
          title: 'Validate spec via MDE Studio MCP',
          detail: 'Verify tabs, steps, mermaid, and code fences',
          command: 'mcp.call mde-studio-mcp::mde_validate',
          output: 'All directives valid. 0 errors.',
          partialRatio: 1,
        },
      ],
      artifactMarkdown: ARCHITECTURE_MARKDOWN,
      assistantSummary: `Completed the **Multi-Agent Backend & API Architecture Spec** :badge[Spec Ready]{variant=accent}

- **Flow Pipeline & Mermaid Diagram** mapping UI, Gateway, Orchestrator, and MCP Hub
- **Multi-Language API Tabs** for TypeScript, Python, and cURL with one-click copy
- **Deployment Steps & Production Checklist** ready for engineering sign-off

Inspect the diagram and copy code snippets from the **Workspace** panel.`,
    }
  }

  if (mode === 'demo' || /เครื่องคำนวณ|เดโม|roi|calculator|demo|interactive|sandbox|simulat/.test(lower)) {
    return {
      category: 'demo',
      artifactTitle: 'Interactive ROI Calculator Demo',
      filename: 'roi-calculator-demo.md',
      plan: [
        'Compute baseline ROI metrics via Data & Finance MCP',
        'Author KaTeX formulas and sandboxed HTML/JS calculator',
        'Enable live interactive sandbox preview',
      ],
      steps: [
        {
          kind: 'analyze',
          title: 'Compute baseline ROI model',
          detail: 'Run deterministic ROI calculation via Data & Finance MCP',
          command: 'mcp.call data-analytics-mcp::calculate_financial_metrics',
          output: 'ROI baseline verified for 25 users saving 4 hrs/wk.',
        },
        {
          kind: 'write',
          title: 'Build runnable HTML/JS demo',
          detail: 'Author sandboxed calculator inside ::: demo directive',
          command: 'workspace.write roi-calculator-demo.md',
          output: 'Created sandboxed interactive ROI calculator with live range sliders.',
          partialRatio: 1,
        },
        {
          kind: 'preview',
          title: 'Enable sandbox preview',
          detail: 'Ready for live execution inside MDE isolated iframe',
          command: 'mde.preview --allow-demos',
          output: 'Sandbox ready. Click "Run demo" in the Workspace to interact.',
          partialRatio: 1,
        },
      ],
      artifactMarkdown: DEMO_MARKDOWN,
      assistantSummary: `Built the **Interactive ROI Calculator** with KaTeX math formulas :badge[Runnable Demo]{variant=accent}

Click **Run demo** in the **Workspace** panel on the right to adjust team size, hours saved, and hourly rate in real time — or switch to **Code** to copy the snippet.`,
    }
  }

  if (mode === 'email' || /email|mjml|newsletter|announcement|release/.test(lower)) {
    return {
      category: 'email',
      artifactTitle: 'Product Release Email',
      filename: 'release-v2-email.md',
      plan: [
        'Configure YAML front matter for Subject, Preview Text & Web URL',
        'Author hero banner, CTA button, feature cards, and accordion tabs',
        'Compile and verify MJML & responsive Email HTML via MDE Studio MCP',
      ],
      steps: [
        {
          kind: 'plan',
          title: 'Structure release email',
          detail: 'Configure front matter metadata and MJML-compatible directives',
          command: 'agent.plan --target mjml-email',
          output: 'Configured MJML blocks: front-matter, hero, button, cards, tabs->accordion, callout.',
        },
        {
          kind: 'write',
          title: 'Draft MDE email document',
          detail: 'Write release-v2-email.md ready for MJML compilation',
          command: 'workspace.write release-v2-email.md',
          output: 'Draft completed. Ready for MJML compilation.',
          partialRatio: 1,
        },
        {
          kind: 'validate',
          title: 'Compile & verify via MDE Studio MCP',
          detail: 'Run mde_compile_email to verify MJML & HTML output',
          command: 'mcp.call mde-studio-mcp::mde_compile_email',
          output: 'Email compiled cleanly. Ready in Email preview tab.',
          partialRatio: 1,
        },
      ],
      artifactMarkdown: EMAIL_MARKDOWN,
      assistantSummary: `Drafted the **MDE Agent 2.0 Release Email** :badge[MJML Ready]{variant=accent}

Preview both **Desktop** and **Mobile** layouts directly in the **Email** tab on the right, inspect the generated **MJML / HTML**, or export ready-to-send files in one click.`,
    }
  }

  return buildDynamicScenario(prompt, mode)
}
