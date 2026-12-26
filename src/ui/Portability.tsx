import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  Copy,
  Download,
  LockKeyhole,
  Plus,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { download } from '../browser/files'
import { handoffText, type ReportRow } from '../core/report'
import { Dialog, plural, Problem } from './common'
import type { Edit } from './EditDialog'

const destinations = ['ChatGPT', 'Codex', 'Another model'] as const
export type Destination = (typeof destinations)[number]
interface Target {
  destination: Destination
  onDestination: (destination: Destination) => void
}

function DestinationPicker({
  destination,
  onDestination,
  disabled,
}: Target & { disabled?: boolean }) {
  return (
    <label className="destination">
      Destination
      <select
        disabled={disabled}
        value={destination}
        onChange={(e) => onDestination(e.target.value as Destination)}
      >
        {destinations.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    </label>
  )
}

function BackupStatus({ value }: { value: string }) {
  if (value === 'Reference only')
    return (
      <span className="warning-text">
        <TriangleAlert /> {value}
      </span>
    )
  if (value === 'Unknown' || value === 'Description only')
    return (
      <span className="muted">
        <CircleHelp /> {value}
      </span>
    )
  return (
    <span className="success-text">
      <CheckCircle2 /> {value}
    </span>
  )
}

interface Props extends Target {
  rows: ReportRow[]
  onAction: (row: ReportRow) => void
  onApprove: (row: ReportRow, value?: string) => void
  onPreview: () => void
  edited: boolean
  edit: Edit
}

function Sharing({
  row,
  onApprove,
  onAction,
}: { row: ReportRow } & Pick<Props, 'onAction' | 'onApprove'>) {
  if (row.selectable && (row.kind === 'document' || row.kind === 'conversation')) {
    return (
      <button
        className={row.included ? 'share-excerpt approved' : 'share-excerpt muted'}
        onClick={() => (row.included ? onApprove(row) : onAction(row))}
      >
        {row.handoff}
        {row.included ? (
          <span>
            Remove<span className="sr-only"> excerpt from {row.label}</span>
          </span>
        ) : (
          <span className="sr-only">Review excerpt for {row.label}</span>
        )}
      </button>
    )
  }
  return row.selectable ? (
    <label className={row.included ? 'approved' : ''}>
      <input
        type="checkbox"
        aria-label={`Include ${row.label}`}
        checked={row.included}
        onChange={(e) => onApprove(row, e.target.checked ? '' : undefined)}
      />
      {row.included ? row.handoff : 'Include'}
    </label>
  ) : (
    <span className="muted">{row.handoff}</span>
  )
}

export function Portability({
  rows,
  onAction,
  onApprove,
  onPreview,
  edit,
  edited,
  ...target
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // Continue elsewhere disappears when the report opens.
    heading.current?.focus({ preventScroll: true })
  }, [])
  const included = rows.filter((r) => r.included).length
  const preserved = rows.filter((r) =>
    ['Preserved', 'Original retained', 'Digest match', 'User supplied'].includes(r.backup),
  ).length
  const references = rows.filter((r) => r.backup === 'Reference only').length
  const descriptions = rows.filter((r) => r.backup === 'Description only').length
  const unknown = rows.filter((r) => r.backup === 'Unknown').length
  return (
    <section aria-labelledby="report-title" className="report">
      <div className="report-intro">
        <div>
          <h2 id="report-title" tabIndex={-1} ref={heading}>
            Portability report
          </h2>
          <p>Check what stays in your backup and choose what to share as Markdown.</p>
        </div>
        <DestinationPicker {...target} />
      </div>
      <div className="report-tools">
        <div className="stack tight">
          <div className="inline">
            <strong aria-live="polite">
              {included} of {rows.length} items in brief
            </strong>
            <button className="text-button" onClick={() => edit({ kind: 'gap' })}>
              <Plus /> Add gap
            </button>
            <button className="text-button" onClick={() => edit({ kind: 'dependency' })}>
              <Plus /> Add dependency
            </button>
          </div>
          {edited && <small>Changing selections will rebuild your edited preview.</small>}
        </div>
        <button className="button primary" disabled={!included} onClick={onPreview}>
          Preview brief <ArrowRight />
        </button>
      </div>
      <div className="report-table">
        <table>
          <caption className="sr-only">Item-level backup status and brief selections</caption>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Private backup</th>
              <th scope="col">Outgoing brief</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                className={row.included ? 'is-included' : ''}
                onClick={(event) => {
                  if (!(event.target as HTMLElement).closest('input, button, label')) onAction(row)
                }}
              >
                <th scope="row">
                  <button className="item-name" onClick={() => onAction(row)}>
                    {row.label}
                  </button>
                  <span className="item-detail">{row.detail}</span>
                  <small>{row.reason}</small>
                </th>
                <td data-label="Private backup" className="backup-status">
                  <BackupStatus value={row.backup} />
                </td>
                <td data-label="Outgoing brief" className="share-choice">
                  <Sharing row={row} onAction={onAction} onApprove={onApprove} />
                </td>
                <td>
                  <button className="text-button" onClick={() => onAction(row)}>
                    {row.action}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="report-totals">
        <LockKeyhole /> Private backup · {preserved} preserved, {references} reference only,{' '}
        {descriptions} description only, {unknown} unknown. {rows.length} items total.
      </p>
    </section>
  )
}

export function BriefDialog({
  generated,
  ensureCurrent,
  draft,
  onEdit,
  onClose,
  ...target
}: {
  generated: string
  ensureCurrent: () => Promise<boolean>
  draft: string | null
  onEdit: (text: string | null) => void
  onClose: () => void
} & Target) {
  const preview = useRef<HTMLTextAreaElement>(null)
  const [copiedText, setCopiedText] = useState<string>()
  const [error, setError] = useState('')
  const text = draft ?? generated
  const codex = target.destination === 'Codex'

  const [sending, setSending] = useState(false)

  async function send(action: 'copy' | 'download') {
    setSending(true)
    try {
      if (!(await ensureCurrent()) || !preview.current) return
      if (action === 'copy') await copy()
      else download('handoff.md', text, 'text/markdown;charset=utf-8')
    } finally {
      setSending(false)
    }
  }

  async function copy() {
    setCopiedText(undefined)
    setError('')
    try {
      await navigator.clipboard.writeText(text)
      setCopiedText(text)
    } catch {
      preview.current?.focus()
      preview.current?.select()
      setError(
        'Copy failed. The preview is selected. Press Ctrl+C or ⌘C, or download the Markdown file.',
      )
    }
  }

  const copyButton = (
    <button
      type="button"
      className={codex ? 'button' : 'button primary'}
      disabled={sending || !text.trim()}
      onClick={() => void send('copy')}
    >
      <Copy />{' '}
      {codex
        ? 'Copy Markdown'
        : target.destination === 'ChatGPT'
          ? 'Copy for ChatGPT'
          : 'Copy for another model'}
    </button>
  )
  const saveButton = (
    <button
      type="button"
      className={codex ? 'button primary' : 'button'}
      disabled={sending || !text.trim()}
      onClick={() => void send('download')}
    >
      <Download /> {codex ? 'Download for Codex' : 'Download Markdown'}
    </button>
  )

  return (
    <Dialog title="Preview brief" onClose={onClose} wide>
      <div className="dialog-body stack">
        <DestinationPicker {...target} disabled={sending} />
        <p>
          {codex
            ? 'Open a fresh Codex session and add the Markdown file as context.'
            : 'Paste the Markdown into a fresh session and ask the model to continue the next task.'}
        </p>
        <div className="stack tight">
          <label className="field">
            Outgoing Markdown
            <textarea
              ref={preview}
              className="brief"
              autoComplete="off"
              readOnly={sending}
              value={text}
              rows={13}
              spellCheck={false}
              onChange={(e) => {
                onEdit(handoffText(e.target.value))
                setError('')
                setCopiedText(undefined)
              }}
            />
          </label>
          <div className="preview-info">
            <small>
              {plural(text.length, 'character')} · Only this text will be copied or downloaded.
            </small>
            {draft !== null && (
              <button
                className="text-button"
                disabled={sending}
                onClick={() => {
                  onEdit(null)
                  setCopiedText(undefined)
                  setError('')
                }}
              >
                <Undo2 /> Reset edits
              </button>
            )}
          </div>
        </div>
        {copiedText === text && (
          <p role="status" className="success">
            <Check /> Copied to clipboard.
          </p>
        )}
        <Problem>{error}</Problem>
      </div>
      <div className="actions">
        {codex ? copyButton : saveButton}
        {codex ? saveButton : copyButton}
      </div>
    </Dialog>
  )
}
