import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'

const virtualId = 'virtual:mde-standalone'
const resolvedId = '\0' + virtualId

async function bundleStandalone(root: string) {
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'warn',
    build: {
      write: false,
      target: 'es2022',
      cssCodeSplit: false,
      assetsInlineLimit: Infinity,
      rollupOptions: {
        input: fileURLToPath(new URL('./src/standalone/runtime.ts', import.meta.url)),
        output: { format: 'iife', inlineDynamicImports: true },
      },
    },
  })

  if (Array.isArray(result) || !('output' in result)) {
    throw new Error('Expected a single standalone MDE bundle.')
  }
  const script = result.output.find(item => item.type === 'chunk')
  const stylesheet = result.output.find(item => item.type === 'asset' && item.fileName.endsWith('.css'))
  if (result.output.length !== 2 || script?.type !== 'chunk' || stylesheet?.type !== 'asset') {
    throw new Error('Standalone MDE needs exactly one script and one stylesheet with embedded assets.')
  }

  const scriptUrl = 'data:text/javascript;base64,' + Buffer.from(script.code).toString('base64')
  const stylesheetUrl = 'data:text/css;base64,' + Buffer.from(stylesheet.source).toString('base64')
  return `export const scriptUrl = ${JSON.stringify(scriptUrl)};\nexport const stylesheetUrl = ${JSON.stringify(stylesheetUrl)};`
}

export function standaloneMde(): Plugin {
  let root: string
  let bundle: ReturnType<typeof bundleStandalone> | undefined
  return {
    name: 'mde-standalone',
    configResolved(config) {
      root = config.root
    },
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id !== resolvedId) return
      this.addWatchFile(fileURLToPath(new URL('./src/standalone/runtime.ts', import.meta.url)))
      bundle ??= bundleStandalone(root).catch(error => {
        bundle = undefined
        throw error
      })
      return bundle
    },
    watchChange(id) {
      if (id.endsWith('/src/standalone/runtime.ts')) bundle = undefined
    },
  }
}
