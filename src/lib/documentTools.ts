import type { MdeTheme } from '../types'
import { compileEmailPreview, validateMde } from './mde.ts'

export async function runDocumentTool(toolName: 'mde_validate' | 'mde_compile_email', md: string, theme: MdeTheme) {
  if (toolName === 'mde_validate') {
    const diagnostics = validateMde(md)
    return {
      data: { valid: diagnostics.length === 0, count: diagnostics.length, diagnostics },
      content:
        diagnostics.length === 0
          ? 'MDE validation passed: 0 directive issues.'
          : `Found ${diagnostics.length} directive issue(s):\n` +
            diagnostics.map((d) => `Line ${d.line}: [${d.directive}/${d.code}] ${d.message}`).join('\n'),
    }
  } else {
    const res = await compileEmailPreview(md, theme)
    if (!res.html) throw new Error('Email compilation returned no HTML.')
    const mjmlBytes = new TextEncoder().encode(res.mjml).length
    const htmlBytes = new TextEncoder().encode(res.html).length
    return {
      data: {
        subject: res.meta.title,
        preview: res.meta.preview,
        mjmlBytes,
        htmlBytes,
        diagnosticsCount: res.diagnostics.length,
      },
      content: `Compiled MJML email.\nSubject: ${res.meta.title}\nMJML: ${mjmlBytes} bytes | HTML: ${htmlBytes} bytes | Diagnostics: ${res.diagnostics.length}`,
    }
  }
}
