import { useId, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { FloatingOptions } from './FloatingOptions'

interface ModelIdPickerProps {
  label: string
  value: string
  placeholder: string
  options: string[]
  onChange: (model: string) => void
}

export function ModelIdPicker({ label, value, placeholder, options, onChange }: ModelIdPickerProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState(false)
  const [active, setActive] = useState(-1)
  const matches = filter ? options.filter(option => option.toLowerCase().includes(value.trim().toLowerCase())) : options

  const showAll = () => {
    setFilter(false)
    setActive(-1)
    setOpen(true)
  }

  const select = (model: string) => {
    onChange(model)
    setOpen(false)
    input.current?.focus()
  }

  return (
    <div
      className="relative space-y-1 text-xs"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && !panel.current?.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div ref={anchor} className="relative rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] focus-within:border-[var(--accent)]">
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? `${id}-list` : undefined}
          aria-activedescendant={open && matches[active] ? `${id}-option-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-9 w-full rounded-lg py-2 pr-10 pl-3 outline-none"
          value={value}
          placeholder={placeholder}
          onChange={event => {
            onChange(event.target.value)
            setFilter(true)
            setOpen(true)
            setActive(-1)
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && open) {
              event.preventDefault()
              setOpen(false)
            }
            if (event.key === 'Enter' && open && matches[active]) {
              event.preventDefault()
              select(matches[active])
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              if (!open) {
                showAll()
                setActive(event.key === 'ArrowUp' ? options.length - 1 : options.length ? 0 : -1)
                return
              }
              const index = event.key === 'ArrowDown' ? active + 1 : Math.max(0, active - 1)
              const next = Math.min(matches.length - 1, index)
              setActive(next)
              document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        <button
          type="button"
          aria-label={`Show ${label.toLowerCase()} options`}
          aria-expanded={open}
          className="absolute inset-y-0 right-0 inline-flex w-9 items-center justify-center rounded-r-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          onClick={() => {
            if (open) setOpen(false)
            else showAll()
            input.current?.focus()
          }}
        >
          <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} strokeWidth={1.8} />
        </button>
      </div>
      {open && (
        <FloatingOptions anchor={anchor} panel={panel}>
          <ul id={`${id}-list`} role="listbox" aria-label={`${label} options`}>
            {matches.map((option, index) => (
              <li
                key={option}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={option === value}
                className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-hover)] ${active === index ? 'bg-[var(--accent-soft)]' : ''}`}
                onPointerDown={event => event.preventDefault()}
                onClick={() => select(option)}
              >
                <span className="min-w-0 flex-1 break-all">{option}</span>
                {option === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />}
              </li>
            ))}
          </ul>
          {!matches.length && (
            <p role="status" className="px-2 py-1.5 text-[var(--text-secondary)]">
              {filter ? 'No matches. You can use the ID you typed.' : 'Load models from the provider or type a model ID.'}
            </p>
          )}
        </FloatingOptions>
      )}
    </div>
  )
}
