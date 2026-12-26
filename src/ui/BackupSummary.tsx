import type { Workspace } from '../core/model'
import { fileStatus } from '../core/report'
import { counts, needsOriginal } from '../core/workspace'
import { plural } from './common'

export function BackupSummary({ workspace }: { workspace: Workspace }) {
  const { conversations, active, available, missing } = counts(workspace)
  const supplied = workspace.documents.filter((doc) => fileStatus(doc).backup === 'User supplied')
  return (
    <ul className="backup-list">
      <li>
        {plural(conversations, 'conversation')} with selected history and{' '}
        {plural(active, 'active decision')}
      </li>
      <li>
        Project context, decision history, gaps and {plural(workspace.notes.length, 'private note')}
      </li>
      <li>{plural(available, 'available document')}</li>
      {supplied.length > 0 && (
        <li>
          User supplied ·{' '}
          {supplied
            .map(
              (doc) => `${doc.name} (${doc.expectedSha256 ? 'digest differs' : 'no prior digest'})`,
            )
            .join(', ')}
        </li>
      )}
      <li>
        {missing
          ? `Missing originals (${missing}) — ${workspace.documents
              .filter(needsOriginal)
              .map((d) => d.name)
              .join(', ')}`
          : 'No missing files'}
      </li>
    </ul>
  )
}
