import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, FileUp, X } from 'lucide-react'

export const plural = (n: number, label: string) => `${n} ${label}${n === 1 ? '' : 's'}`

export function dateTime(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.valueOf())
    ? 'Unknown time'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MiB`
}

export function errorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError')
      return 'Browser storage is full. Back up your work, free space and try again.'
    return 'Browser access failed. Check file and site permissions and try again.'
  }
  return error instanceof Error ? error.message : 'Could not complete this action. Try again.'
}

export function useAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  async function run(action: () => void | Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { error, setError, busy, run }
}

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p className="problem" role="alert">
      <CircleAlert size={17} />
      {children}
    </p>
  ) : null
}

export function Dialog({
  title,
  onClose,
  children,
  wide,
  busy = false,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  wide?: boolean
  busy?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector<HTMLElement>('[data-start]')?.focus()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={wide ? 'wide' : undefined}
      aria-labelledby={id}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          onClick={onClose}
          disabled={busy}
        >
          <X />
        </button>
      </div>
      <div inert={busy}>{children}</div>
      {busy && (
        <div className="pending" role="status">
          Working locally…
        </div>
      )}
    </dialog>
  )
}

export function FilePicker({
  label,
  hint,
  accept,
  disabled,
  onSelect,
}: {
  label: string
  hint: string
  accept?: string
  disabled?: boolean
  onSelect: (file: File) => void
}) {
  return (
    <label className="file-picker">
      <FileUp size={23} />
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input
        type="file"
        aria-label={label}
        accept={accept}
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) onSelect(file)
        }}
      />
    </label>
  )
}

export function Actions({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className="actions">
      <button type="button" className="button" onClick={onClose}>
        Cancel
      </button>
      {children}
    </div>
  )
}

export function Empty({
  children,
  icon,
  title,
}: {
  children: ReactNode
  icon: ReactNode
  title: string
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children}
    </div>
  )
}

export function Field({
  label,
  name,
  value = '',
  placeholder,
  rows = 0,
  required,
  start,
}: {
  label: string
  name: string
  value?: string
  placeholder?: string
  rows?: number
  required?: boolean
  start?: boolean
}) {
  const props = {
    name,
    defaultValue: value,
    placeholder,
    required,
    'data-start': start || undefined,
  }
  return (
    <label className="field">
      {label}
      {rows ? <textarea {...props} rows={rows} /> : <input {...props} />}
    </label>
  )
}
