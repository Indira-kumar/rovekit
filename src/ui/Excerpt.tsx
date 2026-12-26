import { useState } from 'react'
import { handoffText } from '../core/report'

// A read-only text area exposes native selection to mouse and keyboard users.
// Never convert an entire source record into an editable outgoing draft.
export function Excerpt({
  text,
  label,
  onSelect,
}: {
  text: string
  label: string
  onSelect: (text: string) => void
}) {
  const [selection, setSelection] = useState('')
  return (
    <div className="stack tight excerpt">
      <label className="field">
        {label}
        <textarea
          autoComplete="off"
          rows={5}
          readOnly
          value={handoffText(text)}
          onSelect={(event) => {
            const area = event.currentTarget
            setSelection(area.value.slice(area.selectionStart, area.selectionEnd))
          }}
        />
      </label>
      <small>
        Highlight up to 1,200 characters with the mouse or Shift and arrow keys. Only the selection
        can go into the brief.
      </small>
      <div className="inline">
        <button
          className="button compact"
          disabled={!selection.trim() || selection.length > 1200}
          onClick={() => onSelect(selection)}
        >
          Include selected excerpt
        </button>
        <small aria-live="polite">{selection.length} selected</small>
      </div>
    </div>
  )
}
