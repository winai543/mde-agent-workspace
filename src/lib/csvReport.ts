import type { AttachedFile } from '../types'

// Parse logical records so quoted newlines don't affect row counts.
function* records(text: string) {
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = text.startsWith('\uFEFF') ? 1 : 0; i <= text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === undefined) throw new Error('Unclosed quoted CSV field.')
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (ch === '"' && !cell.trim()) {
      quoted = true
    } else if (ch === ',' || ch === '\n' || ch === '\r' || ch === undefined) {
      row.push(cell.trim())
      cell = ''
      if (row.length > 512) throw new Error('CSV preview supports up to 512 columns.')
      if (ch !== ',') {
        if (row.length > 1 || row[0]) yield row
        row = []
        if (ch === '\r' && text[i + 1] === '\n') i++
      }
    } else cell += ch
  }
}

function tableCell(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
}

export function csvReport(file: AttachedFile) {
  const rows = records(file.content)
  const first = rows.next()
  if (first.done) throw new Error('CSV is empty.')
  const headers = first.value.map((name, i) => name || `Column ${i + 1}`)
  const preview: string[][] = []
  const stats = headers.map(() => ({
    count: 0, present: 0, sum: 0, min: Infinity, max: -Infinity,
    labels: [] as string[], values: [] as number[],
  }))
  let count = 0
  for (const row of rows) {
    count++
    if (row.length > headers.length) throw new Error(`Row ${count} has more fields than the CSV header.`)
    if (preview.length < 25) preview.push(row)
    row.forEach((raw, i) => {
      if (!raw) return
      const stat = stats[i]
      stat.present++
      const value = Number(raw)
      if (!Number.isFinite(value)) return
      stat.count++
      stat.sum += value
      stat.min = Math.min(stat.min, value)
      stat.max = Math.max(stat.max, value)
      if (stat.values.length < 12) {
        stat.values.push(value)
        stat.labels.push(i && row[0] ? row[0] : `Row ${count}`)
      }
    })
  }
  const numeric = stats.map((s, i) => ({ ...s, i })).filter(s => s.count && s.count >= s.present * 0.6)
  const chart = numeric.find(s => s.i > 0 && s.count >= 2) ?? numeric.find(s => s.count >= 2)
  const parts = [
    `# Dataset Analysis: ${file.name}`,
    `**Total rows:** ${count} · **Columns:** ${headers.length}`,
  ]
  if (numeric.length) {
    parts.push('## Numeric summary', [
      '| Column | Numeric | Blank | Other | Sum | Mean | Min | Max |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...numeric.map(s => `| ${tableCell(headers[s.i])} | ${s.count} | ${count - s.present} | ${s.present - s.count} | ${s.sum} | ${Number((s.sum / s.count).toFixed(6))} | ${s.min} | ${s.max} |`),
    ].join('\n'))
  }
  if (chart) {
    const name = headers[chart.i]
    const spec = { type: 'bar', title: name, labels: chart.labels, series: [{ name, values: chart.values }] }
    parts.push(`## Chart (first ${chart.values.length} of ${chart.count} numeric values)`, '```chart\n' + JSON.stringify(spec) + '\n```')
  }
  parts.push(`## Data preview (first ${preview.length} of ${count} rows)`, [
    headers, headers.map(() => '---'), ...preview.map(row => headers.map((_, i) => row[i] ?? '')),
  ].map(row => `| ${row.map(tableCell).join(' | ')} |`).join('\n'))
  return {
    title: `Dataset Analysis: ${file.name}`,
    filename: file.name.replace(/\.csv$/i, '-report.md'),
    category: 'dashboard' as const,
    markdown: parts.join('\n\n') + '\n',
    summary: `**${file.name}** — ${count} rows, ${headers.length} columns${chart ? ', chart included' : ''}.`,
  }
}

type CsvOperation = 'sum' | 'average' | 'min' | 'max' | 'count'
type CsvQuery = { operation: CsvOperation; field: string; groupBy?: string }

const csvOperations: Record<string, CsvOperation> = {
  sum: 'sum', รวม: 'sum', 'ผลรวม': 'sum',
  average: 'average', avg: 'average', เฉลี่ย: 'average', ค่าเฉลี่ย: 'average',
  min: 'min', ต่ำสุด: 'min', max: 'max', สูงสุด: 'max',
  count: 'count', นับ: 'count',
}

export function parseCsvQuery(prompt: string): CsvQuery | undefined {
  const match = /^(?:ช่วย\s*)?(sum|average|avg|min|max|count|ผลรวม|รวม|ค่าเฉลี่ย|เฉลี่ย|ต่ำสุด|สูงสุด|นับ)\s*["“]([^"”]+)["”](?:\s*(?:by|แยกตาม|ตาม)\s*["“]([^"”]+)["”])?[.!?]?$/i.exec(prompt.trim())
  if (!match) return
  return {
    operation: csvOperations[match[1].toLowerCase()],
    field: match[2].trim(),
    groupBy: match[3]?.trim(),
  }
}

function columnIndex(headers: string[], name: string) {
  const matches = headers.flatMap((header, i) => header.toLowerCase() === name.toLowerCase() ? [i] : [])
  if (matches.length !== 1) {
    const problem = matches.length ? 'Column name is ambiguous' : 'Column not found'
    throw new Error(`${problem}: ${name}. CSV headers: ${headers.slice(0, 20).join(', ')}`)
  }
  return matches[0]
}

const operationLabels: Record<CsvOperation, string> = {
  sum: 'Sum', average: 'Average', min: 'Minimum', max: 'Maximum', count: 'Nonblank count',
}

function decimal(value: number) {
  if (!Number.isFinite(value)) throw new Error('The result exceeds the numeric range.')
  return String(Number(value.toPrecision(15)))
}

function queryStats() {
  return { rows: 0, present: 0, numeric: 0, sum: 0, min: Infinity, max: -Infinity }
}

export function csvQueryReport(file: AttachedFile, { operation, field, groupBy }: CsvQuery) {
  const rows = records(file.content)
  const first = rows.next()
  if (first.done) throw new Error('CSV is empty.')
  const headers = first.value
  const valueIndex = columnIndex(headers, field)
  const groupIndex = groupBy === undefined ? undefined : columnIndex(headers, groupBy)
  const groups = new Map<string, ReturnType<typeof queryStats>>()
  const totals = queryStats()
  let rowNumber = 0
  for (const row of rows) {
    rowNumber++
    if (row.length > headers.length) throw new Error(`Row ${rowNumber} has more fields than the CSV header.`)
    const raw = row[valueIndex] ?? ''
    const value = raw ? Number(raw) : NaN
    const update = (stats: ReturnType<typeof queryStats>) => {
      stats.rows++
      if (raw) stats.present++
      if (Number.isFinite(value)) {
        stats.numeric++
        stats.sum += value
        stats.min = Math.min(stats.min, value)
        stats.max = Math.max(stats.max, value)
      }
    }
    update(totals)
    if (groupIndex === undefined) continue
    const key = row[groupIndex] ?? ''
    let group = groups.get(key)
    if (!group) {
      if (groups.size >= 10000) throw new Error('Grouping supports up to 10,000 distinct values.')
      group = queryStats()
      groups.set(key, group)
    }
    update(group)
  }
  const result = (stats: ReturnType<typeof queryStats>) => {
    if (operation === 'count') return String(stats.present)
    if (!stats.numeric) return '—'
    switch (operation) {
      case 'sum': return decimal(stats.sum)
      case 'average': return decimal(stats.sum / stats.numeric)
      case 'min': return decimal(stats.min)
      case 'max': return decimal(stats.max)
    }
  }
  const label = operationLabels[operation]
  const title = `${label} · ${headers[valueIndex]}`
  const overall = result(totals)
  const summary = `**${file.name}** — ${title}: ${overall === '—' ? 'no numeric values' : overall} across ${totals.rows} rows${groupBy ? ` · ${groups.size} groups by ${groupBy}` : ''}.`
  const statsRow = (name: string, stats: ReturnType<typeof queryStats>) =>
    `| ${tableCell(name)} | ${result(stats)} | ${stats.rows} | ${stats.numeric} | ${stats.rows - stats.present} | ${stats.present - stats.numeric} |`
  const groupPreview = [...groups].slice(0, 100)
  const markdown = [
    `# ${title}`, '', summary, '',
    `| ${groupBy ? tableCell(groupBy) : 'Scope'} | ${label} | Rows | Numeric | Blank | Other |`,
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    statsRow('Overall', totals),
    ...groupPreview.map(([name, stats]) => statsRow(name || '*(blank)*', stats)),
    ...(groups.size > groupPreview.length ? ['', `Showing the first ${groupPreview.length} of ${groups.size} groups in file order. The overall result includes all rows.`] : []),
    '',
  ].join('\n')
  return {
    title,
    filename: file.name.replace(/\.csv$/i, `-${operation}.md`),
    category: 'dashboard' as const,
    markdown,
    summary,
  }
}
