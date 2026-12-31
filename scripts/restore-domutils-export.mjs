import { readFile, appendFile } from 'node:fs/promises'

// cheerio-select 2.1.0 imports isTag from domutils. Patched domutils 4 moves
// that export to domhandler, where its implementation already lived.
const manifestUrl = new URL('../node_modules/domutils/package.json', import.meta.url)
const { version } = JSON.parse(await readFile(manifestUrl, 'utf8'))

if (version !== '4.1.2') {
  throw new Error('Review the domutils compatibility patch before upgrading domutils.')
}

for (const file of ['index.js', 'index.d.ts']) {
  const url = new URL(`dist/${file}`, manifestUrl)
  const compatibilityExport = 'export { isTag } from "domhandler";'
  if (!(await readFile(url, 'utf8')).includes(compatibilityExport)) {
    await appendFile(url, `\n${compatibilityExport}\n`)
  }
}
