import { useState } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileEdit,
  Loader2,
  Play,
  Plug,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react'
import type { AgentPlanItem, AgentStep, ToolKind } from '../types'

interface AgentTimelineProps {
  plan?: AgentPlanItem[]
  steps?: AgentStep[]
  onInspectStep: (step: AgentStep) => void
}

const TOOL_ICONS: Record<ToolKind, typeof Terminal> = {
  plan: Compass,
  search: Search,
  analyze: Sparkles,
  write: FileEdit,
  validate: ShieldCheck,
  preview: Play,
  export: Terminal,
  mcp: Plug,
}

export function AgentTimeline({
  plan = [],
  steps = [],
  onInspectStep,
}: AgentTimelineProps) {
  const [expanded, setExpanded] = useState(true)

  if (plan.length === 0 && steps.length === 0) return null

  const doneCount = plan.filter((p) => p.done).length
  const progress = plan.length > 0 ? Math.round((doneCount / plan.length) * 100) : 0
  const isRunning = steps.some((s) => s.status === 'running')

  return (
    <div
      className="mb-3 overflow-hidden rounded-2xl border"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-subtle)]"
      >
        <div className="flex items-center gap-2.5">
          {isRunning ? (
            <Loader2
              className="h-4 w-4 animate-spin"
              style={{ color: 'var(--accent)' }}
            />
          ) : (
            <CheckCircle2
              className="h-4 w-4"
              style={{ color: 'var(--accent)' }}
            />
          )}
          <span className="text-xs font-semibold">
            {isRunning
              ? 'Agent is planning and executing...'
              : `Completed ${steps.length} execution step${steps.length === 1 ? '' : 's'}`}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {plan.length > 0 && (
            <div className="flex items-center gap-2">
              <div
                className="h-1.5 w-16 overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--bg-hover)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progress}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
              <span
                className="font-mono text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {doneCount}/{plan.length}
              </span>
            </div>
          )}
          {expanded ? (
            <ChevronDown className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <ChevronRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
          )}
        </div>
      </button>

      {expanded && (
        <div
          className="border-t px-4 py-3 space-y-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {/* Plan Checklist */}
          {plan.length > 0 && (
            <div className="space-y-1.5">
              {plan.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 text-xs"
                  style={{
                    color: item.done ? 'var(--text-secondary)' : 'var(--text-primary)',
                  }}
                >
                  <span
                    className="mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      borderColor: item.done ? 'var(--accent)' : 'var(--border-strong)',
                      backgroundColor: item.done ? 'var(--accent)' : 'transparent',
                      color: '#fff',
                    }}
                  >
                    {item.done && (
                      <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
                        <path
                          d="M2.5 6.2L5 8.7L9.5 3.5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </span>
                  <div className="min-w-0">
                    <span className={item.done ? 'line-through opacity-75' : 'font-medium'}>
                      {item.label}
                    </span>
                    {item.outline && item.outline.length > 0 && (
                      <ol className="mt-1 list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
                        {item.outline.map(label => <li key={label}>{label}</li>)}
                      </ol>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tool Execution Steps */}
          {steps.length > 0 && (
            <div
              className="space-y-1.5 border-t pt-2.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {steps.map((step) => {
                const Icon = TOOL_ICONS[step.kind] ?? Terminal
                const elapsed =
                  step.finishedAt && step.startedAt
                    ? `${Math.max(0.2, (step.finishedAt - step.startedAt) / 1000).toFixed(1)}s`
                    : null

                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onInspectStep(step)}
                    className="flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all hover:border-[var(--accent)]"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-ink)',
                      }}
                    >
                      {step.status === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Icon className="h-3.5 w-3.5" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">
                          {step.title}
                        </span>
                        {step.mcpServer && (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-ink)',
                            }}
                          >
                            MCP · {step.mcpServer}
                          </span>
                        )}
                        {step.command && !step.mcpServer && (
                          <code
                            className="hidden truncate rounded px-1.5 py-0.5 text-[10px] sm:inline-block"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-muted)',
                            }}
                          >
                            {step.command}
                          </code>
                        )}
                      </div>
                      <div
                        className="truncate text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {step.detail}
                      </div>
                    </div>

                    {elapsed && (
                      <span
                        className="shrink-0 font-mono text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {elapsed}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
