import {
  ArrowUpRight,
  CircleCheck,
  CircleDashed,
  FileText,
  Flag,
  LockKeyhole,
  Pencil,
  Plus,
  TriangleAlert,
  Unplug,
  Waypoints,
} from 'lucide-react'
import type { Decision, DocumentRecord, Workspace } from '../core/model'
import type { Edit } from './EditDialog'

interface Props {
  workspace: Workspace
  edit: Edit
  onDecision: (decision: Decision) => void
  onDocument: (doc?: DocumentRecord) => void
}

function Context({ workspace, edit }: Pick<Props, 'workspace' | 'edit'>) {
  const fields = [
    ['Project goal', workspace.goal, 'What are you building?'],
    ['Instructions', workspace.instructions, 'Add rules for the next AI tool.'],
    ['Current state', workspace.state, 'Summarize where the project stands.'],
    ['Next task', workspace.nextTask, 'Choose a concrete next step.'],
  ] as const
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Project context</h2>
        <button className="text-button" onClick={() => edit({ kind: 'context' })}>
          <Pencil /> Edit context
        </button>
      </div>
      <dl className="context-fields">
        {fields.map(([label, text, prompt]) => (
          <div key={label} className={label === 'Next task' ? 'next-task' : ''}>
            <dt>
              {label === 'Next task' && <Flag />}
              {label}
            </dt>
            <dd className="pre-wrap">
              {text || (
                <button className="placeholder" onClick={() => edit({ kind: 'context' })}>
                  {prompt}
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Decisions({
  workspace,
  edit,
  onDecision,
}: Pick<Props, 'workspace' | 'edit' | 'onDecision'>) {
  const decisions = [...workspace.decisions].reverse()
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Decisions</h2>
        <button className="text-button" onClick={() => edit({ kind: 'decision' })}>
          <Plus /> Add decision
        </button>
      </div>
      {!decisions.length && (
        <p className="muted">Add a decision here or create one from a message in Conversations.</p>
      )}
      {decisions.map((decision) => (
        <article key={decision.id} className="decision">
          <div className="inline">
            {decision.supersededBy ? (
              <span className="badge">
                <Waypoints /> Superseded
              </span>
            ) : (
              <span className="badge good">
                <CircleCheck /> Active
              </span>
            )}
            {(decision.source || decision.supersededBy) && (
              <button className="text-button" onClick={() => onDecision(decision)}>
                {decision.supersededBy ? 'Inspect history' : 'View source'} <ArrowUpRight />
              </button>
            )}
            {!decision.supersededBy && (
              <button
                className="icon-button"
                aria-label="Edit decision"
                onClick={() => edit({ kind: 'decision', id: decision.id })}
              >
                <Pencil />
              </button>
            )}
          </div>
          <p className={decision.supersededBy ? 'pre-wrap muted' : 'pre-wrap'}>{decision.text}</p>
        </article>
      ))}
    </section>
  )
}

export function Documents({ workspace, onDocument }: Pick<Props, 'workspace' | 'onDocument'>) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>
          Documents <span className="count">{workspace.documents.length}</span>
        </h2>
        <button className="text-button" onClick={() => onDocument()}>
          <Plus /> Attach
        </button>
      </div>
      {!workspace.documents.length && (
        <p className="muted">
          Attach an original up to 5 MiB or import a chat with file references.
        </p>
      )}
      {workspace.documents.map((file) => (
        <button key={file.id} className="panel-item" onClick={() => onDocument(file)}>
          <FileText />
          <span>
            <strong>{file.name}</strong>
            {!file.original ? (
              <small className="warning-text">Original missing</small>
            ) : (
              <small>
                {!file.reference
                  ? 'Original retained'
                  : file.expectedSha256 === file.original.sha256
                    ? 'Digest match'
                    : 'User supplied'}
              </small>
            )}
          </span>
          <span className="item-action">{file.original ? 'Review' : 'Locate original'}</span>
        </button>
      ))}
    </section>
  )
}

function Notes({ workspace, edit }: Pick<Props, 'workspace' | 'edit'>) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Private notes</h2>
        <button className="text-button" onClick={() => edit({ kind: 'note' })}>
          <Plus /> Add note
        </button>
      </div>
      <p className="muted">Private to this workspace and its backups. Excluded from briefs.</p>
      {workspace.notes.map((note, i) => (
        <button
          key={note.id}
          className="panel-item"
          onClick={() => edit({ kind: 'note', id: note.id })}
        >
          <LockKeyhole />
          <span>Private note {i + 1}</span>
          <span className="item-action">Review</span>
        </button>
      ))}
    </section>
  )
}

function Gaps({ workspace, edit, onDocument }: Pick<Props, 'workspace' | 'edit' | 'onDocument'>) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Gaps &amp; dependencies</h2>
      </div>
      {workspace.gaps.map((gap) => {
        const file = workspace.documents.find((d) => d.id === gap.documentId)
        const resolved = file?.original
        return (
          <button
            key={gap.id}
            className="panel-item"
            onClick={() => (resolved ? onDocument(file) : edit({ kind: 'gap', id: gap.id }))}
          >
            {resolved ? <CircleCheck /> : <TriangleAlert />}
            <span>
              <strong>{resolved ? 'Resolved gap' : 'Known gap'}</strong>
              <small>{resolved ? `${file.name} is available.` : gap.text}</small>
            </span>
          </button>
        )
      })}
      {workspace.dependencies.map((dependency) => (
        <button
          key={dependency.id}
          className="panel-item"
          onClick={() => edit({ kind: 'dependency', id: dependency.id })}
        >
          <Unplug />
          <span>
            <strong>{dependency.name}</strong>
            <small>Manual setup required</small>
          </span>
        </button>
      ))}
      {!workspace.dependencies.length && !workspace.gaps.length && (
        <p className="muted">
          <CircleDashed /> No manual steps recorded.
        </p>
      )}
      <div className="button-row">
        <button className="text-button" onClick={() => edit({ kind: 'gap' })}>
          <Plus /> Add gap
        </button>
        <button className="text-button" onClick={() => edit({ kind: 'dependency' })}>
          <Plus /> Add dependency
        </button>
      </div>
    </section>
  )
}

export function Overview(props: Props) {
  return (
    <div className="overview">
      <div className="stack">
        <Context {...props} />
        <Decisions {...props} />
      </div>
      <div className="stack">
        <Documents {...props} />
        <Gaps {...props} />
        <Notes {...props} />
      </div>
    </div>
  )
}
