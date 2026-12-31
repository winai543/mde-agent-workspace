import { createEngine, type DirectiveDiagnostic, type MdeEngine } from '@winai/mde'
import { mdeUI } from '@winai/mde/ui'
import { htmlRenderer } from '@winai/mde/renderers/html'
import { mjmlRenderer } from '@winai/mde/renderers/mjml'
import type { MdeTheme } from '../types'

let sharedEngine: MdeEngine | null = null

export function getMdeEngine(): MdeEngine {
  if (!sharedEngine) {
    sharedEngine = createEngine()
      .use(mdeUI)
      .use(htmlRenderer)
      .use(mjmlRenderer)
  }
  return sharedEngine
}

export function validateMde(source: string): DirectiveDiagnostic[] {
  try {
    return getMdeEngine().validate(source)
  } catch {
    return []
  }
}

export function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function exportAsMarkdown(source: string, filename: string) {
  const safeName = filename.endsWith('.md') ? filename : `${filename}.md`
  downloadFile(source, safeName, 'text/markdown;charset=utf-8')
}

export function exportAsHtml(source: string, title: string, filename: string, theme: MdeTheme) {
  const engine = getMdeEngine()
  const container = document.createElement('div')
  engine.render(source, container, {
    renderer: 'html',
    theme,
    allowDemos: false,
  })

  const palette =
    theme === 'dark'
      ? { bg: '#0e1014', card: '#181c24', text: '#f4f4f5', border: '#272d3a', accent: '#2dd4bf' }
      : theme === 'ocean'
        ? { bg: '#f2f7fa', card: '#ffffff', text: '#0f2438', border: '#d1e0ec', accent: '#0284c7' }
        : { bg: '#faf9f6', card: '#ffffff', text: '#18181b', border: '#e5e2da', accent: '#0d9488' }

  const htmlDoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  <style>
    :root { color-scheme: ${theme === 'dark' ? 'dark' : 'light'}; }
    body {
      margin: 0;
      padding: 40px 20px;
      background: ${palette.bg};
      color: ${palette.text};
      font-family: Inter, "Noto Sans Thai", system-ui, -apple-system, sans-serif;
      line-height: 1.7;
    }
    main {
      max-width: 860px;
      margin: 0 auto;
      background: ${palette.card};
      border: 1px solid ${palette.border};
      border-radius: 16px;
      padding: 40px 44px;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.05);
    }
    a { color: ${palette.accent}; }
    pre {
      overflow-x: auto;
      padding: 14px 16px;
      border-radius: 10px;
      border: 1px solid ${palette.border};
    }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; }
    th, td { border: 1px solid ${palette.border}; padding: 10px 12px; text-align: left; }
  </style>
</head>
<body>
  <main>${container.innerHTML}</main>
</body>
</html>`

  engine.unmount(container)
  const safeName = filename.replace(/\.md$/i, '') + '.html'
  downloadFile(htmlDoc, safeName, 'text/html;charset=utf-8')
}

export interface CompiledEmailResult {
  mjml: string
  html: string
  diagnostics: DirectiveDiagnostic[]
  meta: {
    title: string
    preview: string
    webUrl: string
  }
}

export async function compileEmailPreview(
  source: string,
  theme: MdeTheme,
): Promise<CompiledEmailResult> {
  const engine = getMdeEngine()
  const env: Record<string, unknown> = {}
  const result = await engine.renderTo(source, {
    renderer: 'mjml',
    compile: true,
    theme,
    env,
  })
  const fm = (env.frontMatter ?? {}) as Record<string, unknown>
  return {
    mjml: result.mjml ?? '',
    html: result.html ?? '',
    diagnostics: result.diagnostics ?? [],
    meta: {
      title: typeof fm.title === 'string' ? fm.title : 'Untitled Email',
      preview: typeof fm.preview === 'string' ? fm.preview : '',
      webUrl: typeof fm.webUrl === 'string' ? fm.webUrl : '',
    },
  }
}

export async function exportAsMjml(
  source: string,
  filename: string,
  theme: MdeTheme,
): Promise<{ diagnostics: DirectiveDiagnostic[]; hasHtml: boolean }> {
  const result = await compileEmailPreview(source, theme)
  const baseName = filename.replace(/\.md$/i, '')
  if (result.mjml) {
    downloadFile(result.mjml, `${baseName}.mjml`, 'application/xml;charset=utf-8')
  }
  return {
    diagnostics: result.diagnostics,
    hasHtml: Boolean(result.html),
  }
}

export async function exportCompiledEmailHtml(
  source: string,
  filename: string,
  theme: MdeTheme,
): Promise<{ diagnostics: DirectiveDiagnostic[] }> {
  const result = await compileEmailPreview(source, theme)
  const baseName = filename.replace(/\.md$/i, '')
  if (result.html) {
    downloadFile(result.html, `${baseName}-email.html`, 'text/html;charset=utf-8')
  }
  return { diagnostics: result.diagnostics }
}
