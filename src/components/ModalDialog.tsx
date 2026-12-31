import { useLayoutEffect, useRef, type ReactNode } from 'react'

interface ModalDialogProps {
  labelId: string
  className: string
  onClose: () => void
  children: ReactNode
}

export function ModalDialog({ labelId, className, onClose, children }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl open:flex backdrop:bg-black/45 backdrop:backdrop-blur-xs ${className}`}
    >
      {children}
    </dialog>
  )
}
