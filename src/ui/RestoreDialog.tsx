import { useState } from 'react'
import { CheckCircle2, ShieldCheck } from 'lucide-react'
import { readJsonFile } from '../browser/files'
import { parseSnapshot } from '../core/backup'
import { claude } from '../core/claude'
import type { Snapshot, Workspace } from '../core/model'
import { counts } from '../core/workspace'
import { Actions, dateTime, Dialog, FilePicker, plural, Problem, useAction } from './common'

function Summary({ workspace, snapshotAt }: { workspace: Workspace; snapshotAt: string }) {
  const { conversations, active, available, missing } = counts(workspace)
  return (
    <div className="restore-summary">
      <h3>{workspace.title}</h3>
      <p>
        Snapshot from <time dateTime={snapshotAt}>{dateTime(snapshotAt)}</time>
      </p>
      <ul>
        <li>
          {plural(conversations, 'conversation')} and {plural(active, 'active decision')}
        </li>
        <li>
          {plural(available, 'available document')} and{' '}
          {plural(workspace.notes.length, 'private note')}
        </li>
        <li>
          {missing
            ? `Missing originals (${missing}) — ${workspace.documents
                .filter((d) => !d.original)
                .map((d) => d.name)
                .join(', ')}`
            : 'No missing originals'}
        </li>
      </ul>
    </div>
  )
}

export function RestoreDialog({
  onRestore,
  onClose,
}: {
  onRestore: (snapshot: Snapshot) => Promise<void>
  onClose: () => void
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const { run, busy, error } = useAction()
  return (
    <Dialog busy={busy} title="Restore backup" onClose={onClose}>
      <div className="dialog-body stack">
        <p>
          Restore a private RoveKit backup into a new workspace. Existing workspaces will stay
          intact, even if the names match.
        </p>
        <FilePicker
          label="Choose backup"
          hint="RoveKit JSON file up to 25 MiB"
          accept=".json,application/json"
          disabled={busy}
          onSelect={(file) => {
            setSnapshot(null)
            void run(async () => {
              const json = await readJsonFile(file, 'restore')
              setSnapshot(await parseSnapshot(json, claude.parse))
            })
          }}
        />
        {snapshot && (
          <>
            <p className="success">
              <ShieldCheck /> Backup and file checks passed
            </p>
            <Summary {...snapshot} />
            <small>Checks detect damaged files. They cannot verify who made this backup.</small>
          </>
        )}
        <Problem>{error}</Problem>
      </div>
      <Actions onClose={onClose}>
        <button
          type="button"
          disabled={!snapshot || busy}
          className="button primary"
          onClick={() => snapshot && void run(() => onRestore(snapshot))}
        >
          {busy ? 'Working…' : 'Restore as new workspace'}
        </button>
      </Actions>
    </Dialog>
  )
}

export function Restored({
  workspace,
  snapshotAt,
  onClose,
}: {
  workspace: Workspace
  snapshotAt: string
  onClose: () => void
}) {
  return (
    <Dialog title="Workspace restored" onClose={onClose}>
      <div className="dialog-body stack">
        <p className="success">
          <CheckCircle2 /> Recovered a new local copy.
        </p>
        <Summary workspace={workspace} snapshotAt={snapshotAt} />
        <button data-start className="button primary" onClick={onClose}>
          Open restored workspace
        </button>
      </div>
    </Dialog>
  )
}
