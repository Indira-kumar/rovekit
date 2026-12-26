import { Download, ShieldAlert } from 'lucide-react'
import { download, safeName } from '../browser/files'
import { serializeSnapshot } from '../core/backup'
import type { Workspace } from '../core/model'
import { BackupSummary } from './BackupSummary'
import { Actions, Dialog, Problem, useAction } from './common'

export function BackupDialog({
  workspace,
  ensureCurrent,
  onClose,
}: {
  workspace: Workspace
  ensureCurrent: () => Promise<boolean>
  onClose: () => void
}) {
  const { run, error, busy } = useAction()

  function save() {
    void run(async () => {
      if (!(await ensureCurrent())) return
      const timestamp = new Date().toISOString()
      const json = serializeSnapshot(workspace)
      download(
        `${safeName(workspace.title)}-${timestamp.replace(/[:.]/g, '-')}.rovekit.json`,
        json,
        'application/json',
      )
      onClose()
    })
  }

  return (
    <Dialog busy={busy} title="Back up workspace" onClose={onClose}>
      <div className="dialog-body stack">
        <p>
          Save a private JSON snapshot of <strong>{workspace.title}</strong> for recovery in
          RoveKit.
        </p>
        <BackupSummary workspace={workspace} />
        <p className="warning">
          <ShieldAlert />
          <span>
            <strong>Private and unencrypted.</strong> Store it somewhere safe. Never paste this
            backup into an AI tool. Use Continue elsewhere to share a short brief.
          </span>
        </p>
        <Problem>{error}</Problem>
      </div>
      <Actions onClose={onClose}>
        <button className="button primary" disabled={busy} onClick={save}>
          <Download /> Download private backup
        </button>
      </Actions>
    </Dialog>
  )
}
