import { useMemo, useState, type FormEvent } from 'react'
import { MessagesSquare, X } from 'lucide-react'
import { readJsonFile } from '../browser/files'
import { claude, mergeConversations } from '../core/claude'
import type { Conversation, Workspace } from '../core/model'
import { createWorkspace } from '../core/workspace'
import { Actions, Dialog, FilePicker, plural, Problem, useAction } from './common'

interface Props {
  current?: Workspace
  onSave: (workspace: Workspace, notice: string) => Promise<void>
  onClose: () => void
}

export function ImportDialog({ current, onSave, onClose }: Props) {
  const [name, setName] = useState('')
  const [fileName, setFileName] = useState('')
  const [chats, setChats] = useState<Conversation[]>([])
  const [selected, setSelected] = useState(new Set<number>())
  const { run, busy, error, setError } = useAction()
  const destination = current?.title ?? name.trim()

  function clear() {
    setFileName('')
    setChats([])
    setSelected(new Set())
    setError('')
  }

  function choose(file: File) {
    clear()
    setFileName(file.name)
    void run(async () => {
      const results = claude.preview(await readJsonFile(file, 'import'))
      if (!results.length)
        throw new Error('No conversations found. Choose a non-empty conversations.json array.')
      setChats(results)
    })
  }

  const chosen = useMemo(() => chats.filter((_, i) => selected.has(i)), [chats, selected])

  function submit(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      const initial = current ?? createWorkspace(name)
      if (!fileName && !current) return onSave(initial, 'Workspace created.')
      const { workspace, added, conflicts, duplicates } = mergeConversations(initial, chosen)
      const summary = [
        added && `Imported ${plural(added, 'conversation')}.`,
        duplicates && `Skipped ${plural(duplicates, 'duplicate')}.`,
        conflicts &&
          `${plural(conflicts, 'conflict')} with changed content. Kept the first version of each chat.`,
      ]
        .filter(Boolean)
        .join(' ')
      if (!added) throw new Error(summary || 'Select at least one conversation to import.')
      await onSave(workspace, summary)
    })
  }

  return (
    <Dialog
      busy={busy}
      title={current ? 'Import conversations' : 'New workspace'}
      onClose={onClose}
      wide={chats.length > 0}
    >
      <form autoComplete="off" onSubmit={submit}>
        <div className="dialog-body stack">
          {current ? (
            <p>
              Import into <strong>{current.title}</strong>. Existing conversations stay intact.
            </p>
          ) : (
            <label className="field">
              Workspace name
              <input
                data-start
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Garden booking app"
              />
            </label>
          )}
          <div className="stack tight">
            <h3>Import from Claude{!current && <span className="muted"> (optional)</span>}</h3>
            <p className="muted">
              Experimental support for an extracted conversations.json array. Only chats you select
              are saved.
            </p>
            {!fileName ? (
              <FilePicker
                label="Choose conversations.json"
                hint="Local JSON file up to 20 MiB"
                accept=".json,application/json"
                onSelect={choose}
                disabled={busy}
              />
            ) : (
              <div className="file-selection">
                <MessagesSquare />
                <span>{fileName}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Remove file"
                  disabled={busy}
                  onClick={clear}
                >
                  <X />
                </button>
              </div>
            )}
          </div>
          {chats.length > 0 && (
            <>
              <fieldset className="chat-options">
                <legend className="sr-only">Choose conversations</legend>
                {chats.map((chat, i) => (
                  <div className="option" key={i}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected.has(i)}
                        onChange={(e) => {
                          const next = new Set(selected)
                          if (e.target.checked) next.add(i)
                          else next.delete(i)
                          setSelected(next)
                        }}
                      />
                      <span>
                        <strong>{chat.title}</strong>
                        <small>
                          {plural(chat.messages.length, 'message')}
                          {chat.ambiguous ? ' · Review branches' : ''}
                        </small>
                      </span>
                    </label>
                    {chat.warnings.length > 0 && (
                      <details>
                        <summary>{plural(chat.warnings.length, 'warning')}</summary>
                        {chat.warnings.map((warning, j) => (
                          <p key={j}>{warning}</p>
                        ))}
                      </details>
                    )}
                  </div>
                ))}
              </fieldset>
              <p role="status">
                <strong>
                  {selected.size} of {chats.length} selected
                </strong>{' '}
                for {destination || 'this new workspace'}. Full raw records and file references stay
                in your private backup.
              </p>
            </>
          )}
          <Problem>{error}</Problem>
        </div>
        <Actions onClose={onClose}>
          <button
            type="submit"
            className="button primary"
            disabled={busy || !destination || (Boolean(fileName || current) && !selected.size)}
          >
            {busy
              ? 'Working…'
              : current
                ? 'Import selected'
                : fileName
                  ? 'Create and import'
                  : 'Create workspace'}
          </button>
        </Actions>
      </form>
    </Dialog>
  )
}
