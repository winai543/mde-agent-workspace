import { useEffect, useRef } from 'react'
import type { DirectiveDiagnostic, RenderEnvironment } from '@winai/mde'
import { getMdeEngine } from '../lib/mde'
import type { MdeTheme } from '../types'

const workspacePrintRules = {
  'mde-table': '.table-toolbar { display: none !important; } .table-viewport { overflow: visible !important; }',
  'mde-ui-dashboard': '.data-api button, .controls button { display: none !important; }',
}

interface MdeRendererProps {
  source: string
  theme: MdeTheme
  allowDemos?: boolean
  anchorPrefix?: string
  taskStorageKey?: string
  variant?: 'chat' | 'workspace'
  onDiagnostics?: (diagnostics: DirectiveDiagnostic[]) => void
  onTaskChange?: (detail: { title: string; index: number; line: number; checked: boolean }) => void
}

export function MdeRenderer({
  source,
  theme,
  allowDemos = true,
  anchorPrefix = '',
  taskStorageKey = '',
  variant = 'workspace',
  onDiagnostics,
  onTaskChange,
}: MdeRendererProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const onDiagnosticsRef = useRef(onDiagnostics)
  const onTaskChangeRef = useRef(onTaskChange)
  onDiagnosticsRef.current = onDiagnostics
  onTaskChangeRef.current = onTaskChange

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const engine = getMdeEngine()
    const env: RenderEnvironment = {}

    try {
      engine.render(source, el, {
        theme,
        allowDemos,
        anchorPrefix,
        taskStorageKey: taskStorageKey || undefined,
        env,
      })
      if (variant === 'workspace') {
        for (const [selector, rules] of Object.entries(workspacePrintRules)) {
          for (const component of el.querySelectorAll(selector)) {
            if (!component.shadowRoot) continue
            const style = document.createElement('style')
            style.textContent = `@media print { ${rules} }`
            component.shadowRoot.append(style)
          }
        }
      }
      if (onDiagnosticsRef.current) {
        onDiagnosticsRef.current(env.diagnostics ?? [])
      }
    } catch (err) {
      el.textContent = source
      console.error('MDE render error:', err)
    }

    const handleTaskChange = (event: Event) => {
      const custom = event as CustomEvent<{
        title: string
        index: number
        line: number
        checked: boolean
      }>
      if (onTaskChangeRef.current && custom.detail) {
        onTaskChangeRef.current(custom.detail)
      }
    }

    el.addEventListener('mde-task-change', handleTaskChange)

    return () => {
      el.removeEventListener('mde-task-change', handleTaskChange)
      engine.unmount(el)
    }
  }, [source, theme, allowDemos, anchorPrefix, taskStorageKey, variant])

  return (
    <div
      ref={containerRef}
      className={
        variant === 'chat'
          ? 'mde-chat-surface w-full overflow-x-auto'
          : 'mde-workspace-surface w-full overflow-x-auto'
      }
    />
  )
}
