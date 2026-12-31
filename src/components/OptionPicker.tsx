import { useId, useRef, useState } from 'react'
import { Check, ChevronDown, type LucideIcon } from 'lucide-react'
import { FloatingOptions } from './FloatingOptions'

interface Choice {
  id: string
  label: string
  Icon?: LucideIcon
}

interface OptionPickerProps {
  label: string
  options: readonly Choice[]
  value: string
  onChange: (value: string) => void
  compact?: boolean
  disabled?: boolean
}

export function OptionPicker({ label, options, value, onChange, compact, disabled }: OptionPickerProps) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const selected = options.find(option => option.id === value) ?? options[0]
  const Icon = selected.Icon

  const show = () => {
    trigger.current?.focus()
    setActive(Math.max(0, options.indexOf(selected)))
    setOpen(true)
  }
  const select = (next: string) => {
    onChange(next)
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div className={compact ? 'min-w-0 text-xs' : 'space-y-1 text-xs'}>
      {!compact && <span className="block">{label}</span>}
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={label}
        aria-describedby={`${id}-value`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-options` : undefined}
        aria-activedescendant={open ? `${id}-option-${active}` : undefined}
        disabled={disabled}
        onBlur={event => {
          if (!panel.current?.contains(event.relatedTarget)) setOpen(false)
        }}
        onClick={() => open ? setOpen(false) : show()}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            setOpen(false)
          }
          if ((event.key === 'Enter' || event.key === ' ') && open) {
            event.preventDefault()
            select(options[active].id)
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp' ||
              (open && (event.key === 'Home' || event.key === 'End'))) {
            event.preventDefault()
            if (!open) {
              show()
              return
            }
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 :
              (active + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length
            setActive(next)
            document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' })
          }
        }}
        className={`flex h-9 max-w-full items-center gap-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
          compact ? 'bg-[var(--bg-subtle)] px-2.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-55' :
            'w-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] pr-2.5 pl-3 text-left'
        }`}
      >
        {Icon && <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />}
        <span id={`${id}-value`} className="min-w-0 flex-1 truncate">{selected.label}</span>
        <ChevronDown aria-hidden="true" strokeWidth={1.8} className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && !disabled && (
        <FloatingOptions anchor={trigger} panel={panel} minWidth={compact ? 196 : 0}>
          <ul id={`${id}-options`} role="listbox" aria-label={label}>
            {options.map(({ id: value, label, Icon: OptionIcon }, index) => (
              <li
                key={value}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={selected.id === value}
                className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-hover)] ${
                  active === index ? 'bg-[var(--accent-soft)]' : ''
                }`}
                onPointerDown={event => event.preventDefault()}
                onClick={() => select(value)}
              >
                {OptionIcon && <OptionIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />}
                <span className="min-w-0 flex-1">{label}</span>
                {selected.id === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />}
              </li>
            ))}
          </ul>
        </FloatingOptions>
      )}
    </div>
  )
}
