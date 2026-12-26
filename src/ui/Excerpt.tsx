import { useState } from 'react'
import { handoffText } from '../core/report'

// WebKit cannot start a keyboard selection in a native readonly textarea.
// Keep the caret movable, block edits and take every slice from the source.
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
  const source = handoffText(text)
  return (
    <div className="stack tight excerpt">
      <label className="field">
        {label}
        <textarea
          autoComplete="off"
          rows={5}
          aria-readonly="true"
          value={source}
          onBeforeInput={(event) => event.preventDefault()}
          onChange={() => setSelection('')}
          onSelect={(event) => {
            const area = event.currentTarget
            setSelection(source.slice(area.selectionStart, area.selectionEnd))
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
