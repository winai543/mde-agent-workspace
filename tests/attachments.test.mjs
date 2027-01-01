import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { csvReport } from '../src/lib/csvReport.ts'
import { executeMcpTool, getBuiltinMcpServers } from '../src/lib/mcpRegistry.ts'
import { pollRemoteJob } from '../src/lib/backgroundRunner.ts'

globalThis.HTMLElement ??= class {}
globalThis.customElements ??= { get: () => undefined, define: () => {} }
register('data:text/javascript,' + encodeURIComponent(`
  export async function load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', shortCircuit: true, source: 'export default "";' }
    return nextLoad(url, context)
  }
`))
const { runAgentTask } = await import('../src/lib/agentEngine.ts')
const file = (name, content) => ({ name, content, size: content.length })
const callbacks = {
  onArtifactUpdate() {}, onPlanUpdate() {}, onStepUpdate() {}, onSummaryUpdate() {},
}

test('CSV summary includes rows beyond preview, keeps quoted fields and skips missing numbers', () => {
  const content = '\uFEFFชื่อ,ยอด\r\n"ก, ""ข""",0\r\nmissing,\r\n"ค|ง\nจ",2\r\n' +
    Array.from({length: 24}, (_, i) => 'item' + i + ',1').join('\n')
  const { markdown } = csvReport(file('test.csv', content))
  assert.ok(markdown.includes('| ยอด | 26 | 1 | 0 | 26 | 1 | 0 | 2 |'))
  assert.ok(markdown.includes('first 25 of 27 rows'))
  assert.ok(markdown.includes('ค\\|ง จ'))
  const chart = JSON.parse(markdown.split('```chart\n')[1].split('\n')[0])
  assert.deepEqual(chart.labels.slice(0, 2), ['ก, "ข"', 'ค|ง\nจ'])
  assert.deepEqual(chart.series[0].values.slice(0, 2), [0, 2])
  assert.equal(chart.labels.length, 12)
  const text = csvReport(file('words.csv', 'name,color\na,blue'))
  assert.doesNotMatch(text.summary + text.markdown, /chart/i)
})

test('built-in processes each attachment, isolates errors, and avoids existing filenames', async () => {
  const outputs = []
  let summary, steps
  await runAgentTask('read https://example.org', 'auto', { provider: 'builtin' }, {
    ...callbacks, onArtifactUpdate: a => outputs.push(a), onStepUpdate: s => { steps = s },
    onSummaryUpdate: s => { summary = s },
  }, undefined, {
    sessionArtifacts: [{id: 'old', filename: 'Notes.md'}],
    mcpServers: getBuiltinMcpServers(),
    attachments: [file('notes.md', '# First'), file('broken.csv', 'name\n"unclosed'),
      file('notes.md', '# Second'), file('sales.csv', 'value\n1\n2')],
  })
  assert.deepEqual(outputs.map(a => a.filename), ['notes-2.md', 'notes-3.md', 'sales-report.md'])
  assert.equal(outputs[1].markdown, '# Second')
  assert.deepEqual(steps.map(s => s.status), ['done', 'error', 'done', 'done'])
  assert.match(summary, /broken.csv.*Unclosed/)
  assert.equal(new Set(outputs.map(a => a.id)).size, 3)
})

test('disabled tools and unavailable storage cannot report a successful memory save', async () => {
  const server = getBuiltinMcpServers().find(s => s.id === 'workspace-memory-mcp')
  for (const disabledTools of [['memory_save_fact'], []]) {
    await assert.rejects(runAgentTask('remember key=value', 'auto', { provider: 'builtin' },
      callbacks, undefined, { mcpServers: [{ ...server, enabled: true, disabledTools }] }),
      disabledTools.length ? /disabled/ : /Could not save/)
  }
})

test('analytics keeps labels paired with valid values', async () => {
  const server = getBuiltinMcpServers().find(s => s.id === 'data-analytics-mcp')
  for (const tool of ['analyze_dataset', 'generate_chart_block']) {
    const res = await executeMcpTool(server, tool, { values: '0,,oops,7', labels: 'a,b,c,d' })
    assert.deepEqual(res.data.labels, ['a','d'])
  }
})

test('a single final poll recovers all worker outputs without duplicating the legacy artifact', async t => {
  const artifacts = [{ id: 'one' }, { id: 'two' }]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', artifacts, artifact: artifacts[1] }))
  const received = []
  await pollRemoteJob('http://localhost:8787', 'job', { ...callbacks, onArtifactUpdate: a => received.push(a) })
  assert.deepEqual(received, artifacts)
})

test('Thai follow-ups use the active document, preserve literal text and ask before ambiguous edits', async () => {
  const currentArtifact = { id: 'doc', filename: 'd.md', markdown: '# ฉบับร่าง\nA A', category: 'report' }
  const outputs = []
  let summary
  const run = prompt => runAgentTask(prompt, 'auto', {provider: 'builtin'}, {
    ...callbacks, onArtifactUpdate: a => outputs.push(a), onSummaryUpdate: s => { summary = s },
  }, undefined, { currentArtifact })
  await run('เปลี่ยน "A" เป็น "B"')
  assert.match(summary, /หลายตำแหน่ง/)
  await run('Add a performance chart')
  assert.match(summary, /Which values/)
  assert.equal(outputs.length, 0)
  await run('เปลี่ยน "ฉบับร่าง" เป็น "$&"')
  assert.equal(outputs[0].markdown, '# $&\nA A')
  await run('เพิ่มกราฟ: ม.ค.=0, ก.พ.=-3.5')
  assert.equal(outputs[1].id, 'doc')
  assert.ok(outputs[1].markdown.includes('"values":[0,-3.5]'))
})

test('Thai output formats take priority over sales keywords in auto mode', async () => {
  const { matchBuiltinScenario } = await import('../src/lib/scenarios.ts')
  assert.equal(matchBuiltinScenario('ทำสไลด์ยอดขาย', 'auto').category, 'presentation')
  assert.equal(matchBuiltinScenario('ทำอีเมลสรุปรายได้', 'auto').category, 'email')
  assert.equal(matchBuiltinScenario('รายงานยอดขาย', 'auto').category, 'dashboard')
  assert.equal(matchBuiltinScenario('ทำสไลด์ยอดขาย', 'email').category, 'email')
})

test('Built-in groups exact CSV calculations over the whole file', async () => {
  const outputs = []
  const input = 'ภูมิภาค,ยอดขาย\n' + 'เหนือ,1\n'.repeat(30) + 'เหนือ,\nใต้,0\nใต้,bad\nใต้,20'
  await runAgentTask('ค่าเฉลี่ย "ยอดขาย" แยกตาม "ภูมิภาค"', 'auto', { provider: 'builtin' }, {
    ...callbacks, onArtifactUpdate: artifact => outputs.push(artifact),
  }, undefined, { attachments: [file('sales.csv', input)] })
  assert.match(outputs[0].markdown, /\| เหนือ \| 1 \| 31 \| 30 \| 1 \| 0 \|/)
  assert.match(outputs[0].markdown, /\| ใต้ \| 10 \| 3 \| 2 \| 0 \| 1 \|/)
})

test('Built-in searches beyond the preview without modifying the source', async () => {
  const markdown = 'line\n'.repeat(1600) + 'เอกสารลับ (test)'
  const outputs = []
  let answer
  await runAgentTask('ค้นหา "(test)"', 'auto', { provider: 'builtin' }, {
    ...callbacks, onArtifactUpdate: a => outputs.push(a), onSummaryUpdate: summary => { answer = summary },
  }, undefined, { currentArtifact: { id: 'a', filename: 'report.md', markdown } })
  assert.match(answer, /1601 \| เอกสารลับ \(test\)/)
  assert.deepEqual(outputs, [])
})

test('external agent retrieves an attachment passage outside the prompt preview', async t => {
  const marker = 'Contract (X) closes on Friday'
  const content = 'Other terms\n'.repeat(1000) + marker
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body)
    calls++
    if (calls === 1) {
      assert.doesNotMatch(JSON.stringify(body.messages), /closes on Friday/)
      const reader = body.tools.find(tool => tool.function.name.endsWith('__mde_read_source'))
      return Response.json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [{
        id: 'read', type: 'function', function: {
          name: reader.function.name, arguments: JSON.stringify({ filename: 'terms.txt', query: '(X)' }),
        },
      }] } }] })
    }
    const toolMessage = body.messages.find(message => message.role === 'tool')
    assert.ok(toolMessage.content.includes(marker))
    return Response.json({ choices: [{ message: { role: 'assistant', content: '<summary>Friday</summary>' } }] })
  })
  let answer
  await runAgentTask('When does contract X close?', 'auto', {
    provider: 'custom', baseUrl: 'https://model.example.test/v1', model: 'test',
    apiKey: '', llmStreaming: false, systemPrompt: '',
  }, { ...callbacks, onSummaryUpdate: summary => { answer = summary } }, undefined, {
    mcpServers: getBuiltinMcpServers(),
    attachments: [file('terms.txt', content)],
  })
  assert.equal(calls, 2)
  assert.equal(answer, 'Friday')
})
