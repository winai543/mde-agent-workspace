import {
  ArrowUp, BarChart3, FileText, ImagePlus, Mail, Paperclip,
  Presentation, Sparkles, Square, Terminal, X,
} from 'lucide-react'
import type { AgentMode, AttachedFile } from '../types'
import { imageDataUrl } from '../lib/images'
import { OptionPicker } from './OptionPicker'

const modes = [
  { id: 'auto', label: 'Auto', Icon: Sparkles, placeholder: 'Describe a task or attach a file…' },
  { id: 'dashboard', label: 'Dashboard', Icon: BarChart3, placeholder: 'Describe the metrics you want to see…' },
  { id: 'presentation', label: 'Slides', Icon: Presentation, placeholder: 'What should the presentation cover?' },
  { id: 'research', label: 'Architecture & Docs', Icon: FileText, placeholder: 'Describe the system or topic to document…' },
  { id: 'demo', label: 'Interactive Demo', Icon: Terminal, placeholder: 'Describe what the demo should do…' },
  { id: 'email', label: 'Email', Icon: Mail, placeholder: 'Describe the email, audience, and call to action…' },
  { id: 'image', label: 'Create Image', Icon: ImagePlus, placeholder: 'Describe the image you want to create…' },
] as const

interface TaskComposerProps {
  prompt: string
  mode: AgentMode
  attachments: AttachedFile[]
  notice: string
  followUp?: boolean
  running?: boolean
  onPrompt: (value: string) => void
  onMode: (value: AgentMode) => void
  onAttach: () => void
  onRemove: (id: string) => void
  onSubmit: () => void
  onStop: () => void
}

export function TaskComposer({
  prompt, mode, attachments, notice, followUp, running,
  onPrompt, onMode, onAttach, onRemove, onSubmit, onStop,
}: TaskComposerProps) {
  const selected = modes.find(item => item.id === mode) ?? modes[0]
  const hasImage = attachments.some(file => file.image)
  const placeholder = hasImage && mode === 'image' ? 'Describe how to edit the reference image…' :
    hasImage && mode === 'auto' ? 'Ask about the attached image…' :
      followUp && mode === 'auto' ? 'Ask a follow-up or refine the workspace…' : selected.placeholder
  const canSubmit = Boolean(prompt.trim() || (mode !== 'image' && attachments.length))
  const iconButton = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

  return (
    <form
      onSubmit={event => {
        event.preventDefault()
        if (!running && canSubmit) onSubmit()
      }}
      className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 shadow-xs transition-colors focus-within:border-[var(--accent)]"
    >
      <textarea
        rows={followUp ? 1 : 2}
        aria-label={followUp ? 'Follow-up prompt' : 'Task prompt'}
        placeholder={placeholder}
        value={prompt}
        onChange={event => onPrompt(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        className={`block max-h-40 w-full resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed outline-none placeholder:text-[var(--text-muted)] [field-sizing:content] ${
          followUp ? 'min-h-9' : 'min-h-16'
        }`}
      />
      {attachments.length > 0 && (
        <ul aria-label="Attachments" className="flex flex-wrap gap-1.5 px-1 pb-2">
          {attachments.map(file => (
            <li key={file.id} className="flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1 pr-1 pl-1.5 text-xs">
              {file.image ?
                <img src={imageDataUrl(file.image)} alt="" className="h-7 w-7 shrink-0 rounded object-cover" /> :
                <Paperclip aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />}
              <span className="max-w-40 truncate" title={file.name}>{file.name}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() => onRemove(file.id)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <p role="status" className="max-h-20 overflow-auto break-words px-2 pb-2 text-xs text-[var(--text-secondary)]">{notice}</p>}
      <div className="flex min-w-0 items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2">
        <button
          type="button"
          onClick={onAttach}
          aria-label="Attach files"
          title="Attach files or images (up to 4, 2 MB each)"
          className={`${iconButton} text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]`}
        >
          <Paperclip aria-hidden="true" className="h-4 w-4" />
        </button>
        <OptionPicker label="Task mode" options={modes} value={selected.id} compact disabled={running}
          onChange={value => onMode(value as AgentMode)} />
        {running ? (
          <button
            type="button"
            aria-label="Stop agent"
            title="Stop agent"
            onClick={onStop}
            className={`${iconButton} ml-auto bg-red-600 text-white hover:bg-red-700`}
          >
            <Square aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            aria-label="Send prompt"
            title="Send prompt (Enter)"
            disabled={!canSubmit}
            className={`${iconButton} ml-auto bg-[var(--accent)] text-white hover:opacity-90 disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)]`}
          >
            <ArrowUp aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
    </form>
  )
}
