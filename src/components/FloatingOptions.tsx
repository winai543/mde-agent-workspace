import { useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

interface FloatingOptionsProps {
  anchor: RefObject<HTMLElement | null>
  panel: RefObject<HTMLDivElement | null>
  children: ReactNode
  minWidth?: number
}

export function FloatingOptions({ anchor, panel, children, minWidth = 0 }: FloatingOptionsProps) {
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' })
  const dialog = anchor.current?.closest('dialog')
  const target = dialog ?? document.body

  useLayoutEffect(() => {
    const align = () => {
      if (!anchor.current) return
      const rect = anchor.current.getBoundingClientRect()
      const bounds = dialog?.getBoundingClientRect()
      const viewport = window.visualViewport
      const top = Math.max(bounds?.top ?? 0, viewport?.offsetTop ?? 0) + 8
      const bottom = Math.min(bounds?.bottom ?? window.innerHeight, viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - 8
      const left = Math.max(bounds?.left ?? 0, viewport?.offsetLeft ?? 0) + 8
      const right = Math.min(bounds?.right ?? window.innerWidth, viewport ? viewport.offsetLeft + viewport.width : window.innerWidth) - 8
      const below = bottom - rect.bottom - 5
      const above = rect.top - top - 5
      const openUp = below < 220 && above > below
      const width = Math.min(Math.max(rect.width, minWidth), right - left)
      setStyle({
        left: Math.max(left, Math.min(rect.left, right - width)),
        width,
        maxHeight: Math.min(240, Math.max(0, openUp ? above : below)),
        ...(openUp ? { bottom: window.innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }),
        visibility: rect.bottom < top || rect.top > bottom ? 'hidden' : 'visible',
      })
    }
    align()
    window.addEventListener('resize', align)
    window.addEventListener('scroll', align, true)
    window.visualViewport?.addEventListener('resize', align)
    window.visualViewport?.addEventListener('scroll', align)
    return () => {
      window.removeEventListener('resize', align)
      window.removeEventListener('scroll', align, true)
      window.visualViewport?.removeEventListener('resize', align)
      window.visualViewport?.removeEventListener('scroll', align)
    }
  }, [anchor, dialog, minWidth])

  return createPortal(
    <div
      ref={panel}
      style={style}
      className="fixed z-50 overflow-y-auto overscroll-contain rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1 text-xs text-[var(--text-primary)] shadow-lg"
    >
      {children}
    </div>,
    target,
  )
}
