import { useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  History,
  MessageSquare,
  Plus,
  Search,
  Sprout,
  Trash2,
  TriangleAlert,
  Waypoints,
} from 'lucide-react'
import orchard from '../../assets/orchard.webp'
import type { Entry } from '../browser/storage'
import { Actions, dateTime, Dialog, Empty, plural, Problem, useAction } from './common'

interface Props {
  entries: Entry[]
  busy: boolean
  onOpen: (entry: Entry) => void
  onDelete: (entry: Entry) => Promise<void>
  onExample: () => void
  onCreate: () => void
  onRestore: () => void
}

function Summary({
  entry,
  onOpen,
  onDelete,
}: {
  entry: Entry
  onOpen: () => void
  onDelete: () => void
}) {
  const { title, counts, updatedAt, restoredFrom, example } = entry
  return (
    <li className="workspace-row">
      <button className="workspace-link" onClick={onOpen}>
        <span className="folder-mark">{example ? <Sprout /> : <Folder />}</span>
        <span className="workspace-desc">
          <span className="row-title">
            <span className="sr-only">Open </span>
            {title}
          </span>
          <span className="workspace-counts">
            <span>
              <MessageSquare />
              {plural(counts.conversations, 'conversation')}
            </span>
            <span>
              <FileText />
              {plural(counts.available, 'available document')}
            </span>
            <span className={counts.missing ? 'warning-text' : ''}>
              {counts.missing > 0 && <TriangleAlert />}
              {counts.missing} missing {counts.missing === 1 ? 'original' : 'originals'}
            </span>
            <span>
              <Waypoints />
              {plural(counts.active, 'active decision')}
            </span>
          </span>
          {restoredFrom && <small>Restored from {dateTime(restoredFrom)}</small>}
        </span>
        <span className="last-active">
          Last active <time dateTime={updatedAt}>{dateTime(updatedAt)}</time>
        </span>
        <ChevronRight />
      </button>
      <button
        className="icon-button danger-hover"
        aria-label={`Delete ${title}`}
        onClick={onDelete}
      >
        <Trash2 />
      </button>
    </li>
  )
}

function DeleteDialog({
  entry,
  onClose,
  onDelete,
}: {
  entry: Entry
  onClose: () => void
  onDelete: (entry: Entry) => Promise<void>
}) {
  const { run, busy, error } = useAction()
  return (
    <Dialog busy={busy} title="Delete local workspace?" onClose={onClose}>
      <div className="dialog-body stack">
        <p>
          This permanently removes <strong>{entry.title}</strong> and its contents from this
          browser. Downloaded backups and other copies will remain.
        </p>
        <p className="muted">Last active {dateTime(entry.updatedAt)}</p>
        <Problem>{error}</Problem>
      </div>
      <Actions onClose={onClose}>
        <button
          className="button danger"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await onDelete(entry)
              onClose()
            })
          }
        >
          Delete workspace
        </button>
      </Actions>
    </Dialog>
  )
}

export function Home({ entries, busy, onOpen, onDelete, onExample, onCreate, onRestore }: Props) {
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const matches = entries.filter((entry) =>
    entry.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  )
  return (
    <main id="main" className="home container">
      <div className="page-heading">
        <h1 tabIndex={-1}>Workspaces</h1>
        <div className="button-row">
          <button className="button" disabled={busy} onClick={onRestore}>
            <History /> Restore backup
          </button>
          <button className="button primary" disabled={busy} onClick={onCreate}>
            <Plus /> New workspace
          </button>
        </div>
      </div>
      {!entries.length && (
        <section className="sample" aria-labelledby="orchard-title">
          <img src={orchard} alt="" />
          <div className="sample-copy">
            <div className="sample-label">
              <Sprout /> Example workspace
            </div>
            <h2 id="orchard-title">Orchard</h2>
            <p>
              Move a garden booking project from Claude to another AI tool. Review a changed
              decision and a missing file.
            </p>
            <button className="button primary" disabled={busy} onClick={onExample}>
              Try an example <ArrowRight />
            </button>
          </div>
        </section>
      )}
      <section className="library" aria-labelledby="library-title">
        <div className="section-heading">
          <h2 id="library-title">
            Saved workspaces <span className="count">{entries.length}</span>
          </h2>
          {entries.length > 0 && (
            <div className="library-tools">
              <label className="search">
                <Search />
                <input
                  type="search"
                  autoComplete="off"
                  aria-label="Search workspaces"
                  placeholder="Search workspaces"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button className="text-button" disabled={busy} onClick={onExample}>
                <Sprout /> Try an example
              </button>
            </div>
          )}
        </div>
        {entries.length === 0 ? (
          <div className="empty-library">
            <Empty icon={<FolderOpen />} title="No saved workspaces yet">
              <p>Create a workspace from scratch or import your Claude conversations.</p>
            </Empty>
          </div>
        ) : matches.length ? (
          <ul className="workspace-list">
            {matches.map((entry) => (
              <Summary
                key={entry.key}
                entry={entry}
                onOpen={() => onOpen(entry)}
                onDelete={() => setDeleting(entry)}
              />
            ))}
          </ul>
        ) : (
          <Empty icon={<Search />} title="No workspaces found">
            <button className="text-button" onClick={() => setQuery('')}>
              Clear search
            </button>
          </Empty>
        )}
      </section>
      <p className="storage-advice">
        <HardDrive /> Stored in this browser only. Download a backup before clearing site data.
      </p>
      {deleting && (
        <DeleteDialog entry={deleting} onClose={() => setDeleting(null)} onDelete={onDelete} />
      )}
    </main>
  )
}
