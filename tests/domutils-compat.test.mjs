import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)

test('Cheerio can use positional selectors with the patched domutils', () => {
  const requireFromMjml = createRequire(require.resolve('mjml-core'))
  const { load } = requireFromMjml('cheerio')
  const select = load('<main><p>First</p><p>Second</p></main>')

  assert.equal(select('main p:first').text(), 'First')
})
