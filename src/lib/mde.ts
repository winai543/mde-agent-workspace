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

export async function exportAsHtml(
  source: string,
  title: string,
  filename: string,
  theme: MdeTheme,
  allowDemos: boolean,
) {
  const { scriptUrl, stylesheetUrl } = await import('virtual:mde-standalone')
  const exportTheme = theme === 'dark' || theme === 'ocean' ? theme : 'light'
  const documentData = JSON.stringify({ source, theme: exportTheme, allowDemos }).replace(/</g, '\\u003c')
  const safeTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const htmlDoc = `<!doctype html>
<html lang="en" data-export-theme="${exportTheme}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="${stylesheetUrl}">
  <style>
    :root {
      color-scheme: light;
      --export-canvas: #eef0f6;
      --export-glow: #e2e3f2;
      --export-edge: #dfe1ed;
      --export-shadow: 0 14px 44px #25234614, 0 2px 8px #2523460a;
      background-color: var(--export-canvas);
    }
    :root[data-export-theme="dark"] {
      color-scheme: dark;
      --export-canvas: #10111b;
      --export-glow: #23243a;
      --export-edge: #303247;
      --export-shadow: 0 14px 44px #0005, 0 2px 8px #0003;
    }
    :root[data-export-theme="ocean"] {
      --export-canvas: #e7f1f8;
      --export-glow: #d4e9f6;
      --export-edge: #cadfeb;
      --export-shadow: 0 14px 44px #1745631a, 0 2px 8px #1745630a;
    }
    body {
      box-sizing: border-box;
      min-height: 100vh;
      margin: 0;
      padding: clamp(12px, 4vw, 48px);
      background: radial-gradient(ellipse 75% 32rem at 50% 0, var(--export-glow), transparent)
        var(--export-canvas);
    }
    #mde-output { max-width: 1280px; margin-inline: auto; min-width: 0; }
    #mde-output > mde-document {
      box-sizing: border-box;
      min-width: 0;
      padding: clamp(16px, 3.2vw, 48px);
      border: 1px solid var(--export-edge);
      border-radius: clamp(14px, 2vw, 24px);
      box-shadow: var(--export-shadow);
    }
    @media print {
      :root, body { background: #fff; }
      body { padding: 0; }
      #mde-output > mde-document { border: 0; border-radius: 0; box-shadow: none; padding: 0; }
    }
  </style>
</head>
<body>
  <main id="mde-output"><noscript>Enable JavaScript to view this interactive MDE document.</noscript></main>
  <script id="mde-source" type="application/json">${documentData}</script>
  <script src="${scriptUrl}"></script>
</body>
</html>`

  const safeName = filename.replace(/\.(?:md|markdown|txt)$/i, '') + '.html'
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

export async function printCompiledEmail(source: string, title: string, theme: MdeTheme) {
  const { html } = await compileEmailPreview(source, theme)
  if (!html.trim()) throw new Error('The email renderer returned no printable content.')

  const frame = document.createElement('iframe')
  frame.className = 'email-print-frame no-print'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
  frame.setAttribute('referrerpolicy', 'no-referrer')
  frame.srcdoc = html

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('The email took too long to load for printing.')), 15000)
      frame.onload = () => {
        window.clearTimeout(timeout)
        resolve()
      }
      document.body.append(frame)
    })
    const printWindow = frame.contentWindow
    const printDocument = frame.contentDocument
    if (!printWindow || !printDocument) throw new Error('The browser could not prepare the email for printing.')

    printDocument.title = title
    const css = printDocument.createElement('style')
    css.textContent = `@media print {
      @page { margin: 12mm; }
      /* Use plain paper for the email canvas while retaining colors inside the message. */
      html, body, body > [aria-roledescription="email"] { background: #fff !important; }
      body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      /* MJML wraps the message in a single-cell table and an inline column. */
      [aria-roledescription="email"] > div > table[role="presentation"],
      [aria-roledescription="email"] > div > table[role="presentation"] > tbody,
      [aria-roledescription="email"] > div > table[role="presentation"] > tbody > tr,
      [aria-roledescription="email"] > div > table[role="presentation"] > tbody > tr > td,
      [aria-roledescription="email"] .mj-column-per-100 {
        display: block !important;
      }
      .mj-column-per-100 > table > tbody > tr { break-inside: avoid; }
    }`
    printDocument.head.append(css)

    const cleanup = () => {
      window.removeEventListener('afterprint', cleanup)
      frame.remove()
    }
    printWindow.addEventListener('afterprint', cleanup, { once: true })
    window.addEventListener('afterprint', cleanup, { once: true })
    try {
      printWindow.print()
    } catch (error) {
      cleanup()
      throw error
    }
  } catch (error) {
    frame.remove()
    throw error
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
