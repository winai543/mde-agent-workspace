import assert from 'node:assert/strict'
import test from 'node:test'
import { highlightSource, loadHighlighter, MAX_HIGHLIGHT_LENGTH, structuredOutputLanguage } from '../src/lib/syntax.ts'

test('MJML and HTML highlight markup and escape content instead of rendering it', async () => {
  const engine = await loadHighlighter()
  const mjml = '<mj-text color="#4020bb">ภาษาไทย & <img src=x onerror=alert(1)></mj-text>'
  const highlighted = highlightSource(engine, mjml, 'mjml')
  assert.match(highlighted, /class="hljs-name">mj-text/)
  assert.match(highlighted, /class="hljs-attr">color/)
  assert.match(highlighted, /ภาษาไทย &amp;/)
  assert.doesNotMatch(highlighted, /<img\b/)
  assert.match(highlightSource(engine, '<style>body { color: red; }</style>', 'html'), /language-css/)
})

test('Markdown and JSON use known grammars without guessing for plain logs', async () => {
  const engine = await loadHighlighter()
  assert.match(highlightSource(engine, '# Heading\n\n**Bold**', 'markdown'), /hljs-section/)
  const json = '{"ok": true, "count": 3}'
  assert.equal(structuredOutputLanguage(json), 'json')
  assert.match(highlightSource(engine, json, 'json'), /hljs-attr/)
  assert.equal(structuredOutputLanguage('A plain diagnostic message.'), undefined)
  assert.equal(structuredOutputLanguage('[Error] Could not open a connection.'), undefined)
  assert.equal(highlightSource(engine, json, 'unknown-language'), null)
  assert.equal(highlightSource(engine, 'x'.repeat(MAX_HIGHLIGHT_LENGTH + 1), 'markdown'), null)
})
