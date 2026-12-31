import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, History, Trash2, X } from 'lucide-react'
import { ModalDialog } from './ModalDialog'
import { OptionPicker } from './OptionPicker'
import { downloadFile } from '../lib/mde'
import {
  clearUsage, listUsageSince, subscribeUsage, summarizeUsage, usageFields, usageWritesFailed,
  type LlmApi, type LlmStage, type LlmUsage, type UsageRecord, type UsageStatus,
} from '../lib/llmUsage'

const roles: Record<LlmStage, string> = {
  main: 'Main model', planner: 'Planning', suggestions: 'Suggestions', image: 'Image', test: 'Connection test',
}
const statuses: Record<UsageStatus, string> = {
  completed: 'Completed', failed: 'Failed', incomplete: 'Incomplete',
  cancelled: 'Cancelled', unconfirmed: 'Unconfirmed',
}
const apis: Record<LlmApi, string> = {
  chat: 'Chat Completions', responses: 'Responses', gemini: 'Gemini GenerateContent', images: 'Images',
}
const usageLabels: Record<keyof LlmUsage, string> = {
  inputTokens: 'Input', outputTokens: 'Output', totalTokens: 'Total', cachedInputTokens: 'Cached input',
  cacheWriteTokens: 'Cache writes', reasoningTokens: 'Reasoning', toolInputTokens: 'Tool input',
}
const tokens = new Intl.NumberFormat()
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' })
const pageSize = 25
const day = 24 * 60 * 60 * 1000
const metricColumns = ['inputTokens', 'outputTokens', 'cachedInputTokens', 'totalTokens'] as const

function numeric(value: number | undefined) {
  return value === undefined ? '—' : tokens.format(value)
}

function csvValue(value: string | number | undefined) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^[\s]*[=+@-]/.test(text)) text = "'" + text
  return '"' + text.replace(/"/g, '""') + '"'
}

function exportUsage(records: UsageRecord[]) {
  const headings = ['requestId', 'startedAt', 'durationMs', 'provider', 'model', 'api', 'stage', 'status',
    'httpStatus', 'reason', 'resolvedModel', 'responseId', 'providerRequestId', 'sessionId', 'messageId', ...usageFields]
  const body = records.map(record => [
    record.id, new Date(record.startedAt).toISOString(),
    record.finishedAt === undefined ? undefined : Math.max(0, record.finishedAt - record.startedAt),
    record.provider, record.model, record.api, record.stage, record.status,
    record.httpStatus, record.reason, record.resolvedModel, record.responseId, record.providerRequestId, record.sessionId, record.messageId,
    ...usageFields.map(field => record.usage?.[field]),
  ].map(csvValue).join(','))
  downloadFile([headings.join(','), ...body].join('\r\n'), 'mde-usage.csv', 'text/csv;charset=utf-8')
}

export function UsageModal({ onClose, activeSessionId }: { onClose: () => void; activeSessionId: string | null }) {
  const [records, setRecords] = useState<UsageRecord[]>([])
  const [range, setRange] = useState('30')
  const [provider, setProvider] = useState('all')
  const [stage, setStage] = useState('all')
  const [status, setStatus] = useState('all')
  const [model, setModel] = useState('')
  const [currentTask, setCurrentTask] = useState(false)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [clearError, setClearError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)

  useEffect(() => {
    let request = 0
    let active = true
    const refresh = async () => {
      const version = ++request
      try {
        const items = await listUsageSince(range === 'all' ? undefined : Date.now() - Number(range) * day)
        if (!active || version !== request) return
        setRecords(items)
        setLoadError('')
      } catch {
        if (active && version === request) setLoadError('Browser storage could not be read. Usage totals may be unavailable.')
      } finally {
        if (active && version === request) setLoading(false)
      }
    }
    setLoading(true)
    const unsubscribe = subscribeUsage(() => { void refresh() })
    void refresh()
    return () => {
      active = false
      unsubscribe()
    }
  }, [range])

  const filtered = records.filter(row =>
    (provider === 'all' || row.provider === provider) &&
    (stage === 'all' || row.stage === stage) &&
    (status === 'all' || row.status === status) &&
    (!currentTask || row.sessionId === activeSessionId) &&
    [row.model, row.resolvedModel].some(value => value?.toLowerCase().includes(model.trim().toLowerCase())),
  )
  const totals = summarizeUsage(filtered)
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const visiblePage = Math.min(page, pageCount)
  const start = (visiblePage - 1) * pageSize
  const visible = filtered.slice(start, start + pageSize)
  const withoutTotal = filtered.length - totals.totalTokens.reported

  const changeFilter = (setValue: (value: string) => void, value: string) => {
    setValue(value)
    setPage(1)
  }

  const handleClear = async () => {
    setClearing(true)
    setClearError('')
    try {
      await clearUsage()
      setConfirmClear(false)
      setPage(1)
    } catch {
      setClearError('Usage logs could not be cleared.')
    } finally {
      setClearing(false)
    }
  }

  const actionClass = 'inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50'

  return (
    <ModalDialog labelId="usage-title" className="max-w-6xl" onClose={onClose}>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <History aria-hidden="true" className="h-4 w-4 text-[var(--accent)]" />
          <h2 id="usage-title" className="text-sm font-semibold">Usage & Logs</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close usage logs"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]">
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <OptionPicker label="Period" value={range} onChange={value => changeFilter(setRange, value)} options={[
            { id: '1', label: 'Last 24 hours' }, { id: '7', label: 'Last 7 days' },
            { id: '30', label: 'Last 30 days' }, { id: 'all', label: 'All time' },
          ]} />
          <OptionPicker label="Provider" value={provider} onChange={value => changeFilter(setProvider, value)} options={[
            { id: 'all', label: 'All providers' }, { id: 'openai', label: 'OpenAI' },
            { id: 'gemini', label: 'Gemini' }, { id: 'custom', label: 'Custom' },
          ]} />
          <OptionPicker label="Role" value={stage} onChange={value => changeFilter(setStage, value)}
            options={[{ id: 'all', label: 'All roles' }, ...Object.entries(roles).map(([id, label]) => ({ id, label }))]} />
          <OptionPicker label="Status" value={status} onChange={value => changeFilter(setStatus, value)}
            options={[{ id: 'all', label: 'All statuses' }, ...Object.entries(statuses).map(([id, label]) => ({ id, label }))]} />
          <label className="block space-y-1 text-xs">
            <span className="block">Model</span>
            <input value={model} onChange={event => changeFilter(setModel, event.target.value)} placeholder="Filter model ID"
              className="h-9 w-full rounded-lg border border-[var(--border-hairline)] px-3 outline-none focus:border-[var(--accent)]" />
          </label>
        </div>

        {activeSessionId && (
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={currentTask} onChange={event => { setCurrentTask(event.target.checked); setPage(1) }} />
            Current task only
          </label>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
            <div className="text-xs text-[var(--text-secondary)]">Requests</div>
            <div className="text-xl font-semibold tabular-nums">{loading || loadError ? '—' : tokens.format(filtered.length)}</div>
            <p className="text-[11px] text-[var(--text-secondary)]">{withoutTotal} without a reported total</p>
          </div>
          {metricColumns.map(field => (
            <div key={field} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
              <div className="text-xs text-[var(--text-secondary)]">{usageLabels[field]} tokens</div>
              <div className="text-xl font-semibold tabular-nums">
                {numeric(!loading && !loadError && totals[field].reported ? totals[field].tokens : undefined)}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">{totals[field].reported} of {filtered.length} reported</p>
            </div>
          ))}
        </div>

        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
          These counts come from responses received by this browser. A dash means the provider did not report a count.
          Cached input is part of input when reported. Providers may count reasoning differently, so use the reported total for each request.
        </p>

        {(loadError || clearError || usageWritesFailed()) && (
          <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs">
            {loadError || clearError || 'Some usage entries could not be saved in browser storage.'}
          </p>
        )}

        <div className="overflow-auto rounded-xl border border-[var(--border-hairline)]">
          <table className="w-full min-w-[820px] text-left text-xs">
            <caption className="sr-only">Provider-reported usage for each LLM request</caption>
            <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th scope="col" className="px-3 py-2">Time</th>
                <th scope="col" className="px-3 py-2">Provider & model</th>
                <th scope="col" className="px-3 py-2">Role / status</th>
                {metricColumns.map(field => (
                  <th key={field} scope="col" className="px-3 py-2 text-right">{usageLabels[field]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && !loadError && visible.map(row => (
                <tr key={row.id} className="border-t border-[var(--border-hairline)] align-top">
                  <td className="whitespace-nowrap px-3 py-2">
                    {date.format(row.startedAt)}
                    {row.finishedAt !== undefined && <div className="text-[11px] text-[var(--text-muted)]">
                      {(Math.max(0, row.finishedAt - row.startedAt) / 1000).toFixed(1)}s
                    </div>}
                  </td>
                  <td className="max-w-56 break-all px-3 py-2">
                    <div className="font-medium">{row.model}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{row.provider} · {apis[row.api]}</div>
                    {row.resolvedModel && row.resolvedModel !== row.model && (
                      <div className="text-[11px] text-[var(--text-muted)]">Reported as {row.resolvedModel}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {roles[row.stage]}
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {statuses[row.status]}{row.httpStatus ? ` · HTTP ${row.httpStatus}` : row.reason ? ` · ${row.reason}` : ''}
                    </div>
                  </td>
                  {metricColumns.map(field => (
                    <td key={field} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {numeric(row.usage?.[field])}
                      {field === 'inputTokens' && row.usage?.toolInputTokens !== undefined &&
                        <div className="text-[11px] text-[var(--text-muted)]">{tokens.format(row.usage.toolInputTokens)} tool input</div>}
                      {field === 'outputTokens' && row.usage?.reasoningTokens !== undefined &&
                        <div className="text-[11px] text-[var(--text-muted)]">{tokens.format(row.usage.reasoningTokens)} reasoning</div>}
                      {field === 'cachedInputTokens' && row.usage?.cacheWriteTokens !== undefined &&
                        <div className="text-[11px] text-[var(--text-muted)]">{tokens.format(row.usage.cacheWriteTokens)} written</div>}
                    </td>
                  ))}
                </tr>
              ))}
              {(loading || loadError || !visible.length) && (
                <tr><td colSpan={7} className="p-5 text-center text-[var(--text-secondary)]">
                  {loading ? 'Loading usage…' : loadError ? 'Usage unavailable.' : 'No requests match these filters.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>

        {pageCount > 1 && (
          <div className="flex items-center justify-end gap-2 text-xs">
            <button type="button" aria-label="Previous log page" className={actionClass} disabled={visiblePage <= 1}
              onClick={() => setPage(visiblePage - 1)}><ChevronLeft className="h-4 w-4" /></button>
            <span>Page {visiblePage} of {pageCount}</span>
            <button type="button" aria-label="Next log page" className={actionClass} disabled={visiblePage >= pageCount}
              onClick={() => setPage(visiblePage + 1)}><ChevronRight className="h-4 w-4" /></button>
          </div>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-5 py-3">
        {confirmClear ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs">Clear all local LLM usage logs?</span>
            <button type="button" className={actionClass} onClick={() => setConfirmClear(false)} disabled={clearing}>Cancel</button>
            <button type="button" className={`${actionClass} text-red-600`} onClick={handleClear} disabled={clearing}>Clear all logs</button>
          </div>
        ) : (
          <button type="button" className={actionClass} onClick={() => setConfirmClear(true)} disabled={loading || Boolean(loadError)}>
            <Trash2 className="h-3.5 w-3.5" /> Clear logs
          </button>
        )}
        <button type="button" className={actionClass} disabled={!filtered.length || loading || Boolean(loadError)} onClick={() => exportUsage(filtered)}>
          <Download className="h-3.5 w-3.5" /> Export filtered CSV
        </button>
      </footer>
    </ModalDialog>
  )
}
