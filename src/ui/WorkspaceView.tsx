import { useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  ClipboardCheck,
  LayoutDashboard,
  MessagesSquare,
  TriangleAlert,
} from 'lucide-react'
import { requireCurrent, type LocalWorkspace } from '../browser/storage'
import { claude } from '../core/claude'
import { renderMarkdown } from '../core/markdown'
import type { Conversation, Decision, DocumentRecord, Source } from '../core/model'
import { buildReport, type ReportRow } from '../core/report'
import { needsOriginal } from '../core/workspace'
import { BackupDialog } from './BackupDialog'
import { dateTime, Dialog, errorMessage, plural } from './common'
import { ConversationExcerpt, Conversations, DecisionSource } from './Conversations'
import { DocumentDialog } from './DocumentDialog'
import { EditDialog, type Edit, type EditTarget, type Save } from './EditDialog'
import { ImportDialog } from './ImportDialog'
import { Overview } from './Overview'
import { BriefDialog, Portability, type Destination } from './Portability'

type Modal =
  | { kind: 'outdated'; reason: string }
  | { kind: 'edit'; target: EditTarget }
  | { kind: 'source'; decision: Decision }
  | { kind: 'file'; doc?: DocumentRecord; row?: ReportRow }
  | { kind: 'conversation'; chat: Conversation; row: ReportRow }
  | { kind: 'backup' | 'preview' | 'import' | 'memory' }

type Tab = 'overview' | 'conversations' | 'report'

export function WorkspaceView({
  local,
  onSave,
  notify,
}: {
  local: LocalWorkspace
  onSave: Save
  notify: (message: string) => void
}) {
  const { workspace, entry } = local
  const [tab, setTab] = useState<Tab>('overview')
  const [focus, setFocus] = useState<Source>()
  const [modal, displayModal] = useState<Modal>()
  const exportRequest = useRef(0)
  const [destination, setDestination] = useState<Destination>('ChatGPT')
  const [selection, setSelection] = useState(new Map<string, string>())
  const [draft, setDraft] = useState<string | null>(null)
  const close = () => setModal(undefined)
  const edit: Edit = (target) => setModal({ kind: 'edit', target })
  const chats = useMemo(() => workspace.conversations.map(claude.parse), [workspace.conversations])
  const rows = useMemo(
    () => buildReport(workspace, chats, selection),
    [workspace, chats, selection],
  )
  const missing = workspace.documents.filter(needsOriginal)

  // Opening or dismissing a dialog, switching tabs and revising a selection
  // all supersede any pending export check, including a late error.
  function setModal(next?: Modal) {
    exportRequest.current++
    displayModal(next)
  }

  function approve(row: ReportRow, value?: string) {
    const next = new Map(selection)
    if (value === undefined) next.delete(row.key)
    else next.set(row.key, value)
    setSelection(next)
    setDraft(null)
    close()
  }

  const save: Save = async (next, message) => {
    await onSave(next, message)
    if (!selection.size) return close()
    // Approval applies to the reviewed text. An edit or supersession must
    // never silently replace it in a draft the user previously approved.
    const reviewed = new Map(rows.filter((r) => r.included).map((r) => [r.key, r.detail]))
    const kept = new Map<string, string>()
    const nextChats =
      next.conversations === workspace.conversations ? chats : next.conversations.map(claude.parse)
    for (const row of buildReport(next, nextChats, selection)) {
      // A multiline title and goal can move the line break between fields
      // without changing their combined report text.
      if (row.kind === 'goal' && (next.title !== workspace.title || next.goal !== workspace.goal))
        continue
      if (row.included && reviewed.get(row.key) === row.detail) {
        kept.set(row.key, selection.get(row.key)!)
      }
    }
    if (kept.size !== selection.size) {
      setSelection(kept)
      setDraft(null)
      notify(`${message} Changed items need fresh approval.`)
    }
    close()
  }

  async function ensureCurrent() {
    const request = ++exportRequest.current
    try {
      await requireCurrent(entry)
      return request === exportRequest.current
    } catch (error) {
      if (request !== exportRequest.current) return false
      setSelection(new Map())
      setDraft(null)
      setModal({ kind: 'outdated', reason: errorMessage(error) })
      return false
    }
  }

  async function openExport(kind: 'backup' | 'preview') {
    if (await ensureCurrent()) setModal({ kind })
  }

  function inspect(row: ReportRow) {
    const { kind, id } = row
    switch (kind) {
      case 'decision': {
        const decision = workspace.decisions.find((d) => d.id === id)!
        if (decision.source || decision.supersededBy) setModal({ kind: 'source', decision })
        else edit({ kind, id })
        break
      }
      case 'conversation':
        setModal({ kind, chat: chats.find((chat) => chat.id === id)!, row })
        break
      case 'document':
        setModal({ kind: 'file', doc: workspace.documents.find((d) => d.id === id), row })
        break
      case 'gap': {
        const gap = workspace.gaps.find((g) => g.id === id)!
        const doc = workspace.documents.find((d) => d.id === gap.documentId)
        if (doc && !needsOriginal(doc)) setModal({ kind: 'file', doc })
        else edit({ kind, id })
        break
      }
      case 'note':
      case 'dependency':
        edit({ kind, id })
        break
      case 'memory':
        setModal({ kind })
        break
      default:
        edit({ kind: 'context' })
    }
  }

  function showTab(next: Tab, source?: Source) {
    setFocus(source)
    setTab(next)
    close()
  }

  const target = { destination, onDestination: setDestination }

  return (
    <main className="container workspace" id="main">
      <a className="text-button back" href="#">
        <ArrowLeft /> Workspaces
      </a>
      <div className="page-heading">
        <div className="title-group">
          <h1 tabIndex={-1}>{workspace.title}</h1>
          {missing.length ? (
            <button
              className="badge attention"
              onClick={() => setModal({ kind: 'file', doc: missing[0] })}
            >
              <TriangleAlert /> {plural(missing.length, 'file')} missing · Locate
            </button>
          ) : (
            <span className="badge good">
              <CircleCheck /> No missing files
            </span>
          )}
        </div>
        <div className="button-row">
          <button className="button" onClick={() => void openExport('backup')}>
            <Archive /> Back up workspace
          </button>
          {tab !== 'report' && (
            <button className="button primary" onClick={() => showTab('report')}>
              Continue elsewhere <ArrowRight />
            </button>
          )}
        </div>
      </div>
      {entry.restoredFrom && (
        <p className="restored-info">Restored from the {dateTime(entry.restoredFrom)} snapshot</p>
      )}
      <nav className="tabs" aria-label="Workspace sections">
        <button
          aria-current={tab === 'overview' ? 'page' : undefined}
          onClick={() => showTab('overview')}
        >
          <LayoutDashboard /> Overview
        </button>
        <button
          aria-current={tab === 'conversations' ? 'page' : undefined}
          onClick={() => showTab('conversations')}
        >
          <MessagesSquare /> Conversations <span className="count">{chats.length}</span>
        </button>
        <button
          aria-current={tab === 'report' ? 'page' : undefined}
          onClick={() => showTab('report')}
        >
          <ClipboardCheck /> Portability report
        </button>
      </nav>
      {tab === 'overview' && (
        <Overview
          workspace={workspace}
          edit={edit}
          onDecision={(decision) => setModal({ kind: 'source', decision })}
          onDocument={(doc) => setModal({ kind: 'file', doc })}
        />
      )}
      {tab === 'conversations' && (
        <Conversations
          conversations={chats}
          focus={focus}
          edit={edit}
          onImport={() => setModal({ kind: 'import' })}
        />
      )}
      {tab === 'report' && (
        <Portability
          rows={rows}
          edit={edit}
          onAction={inspect}
          onApprove={approve}
          onPreview={() => void openExport('preview')}
          edited={draft !== null}
          {...target}
        />
      )}
      {modal?.kind === 'edit' && (
        <EditDialog workspace={workspace} target={modal.target} onSave={save} onClose={close} />
      )}
      {modal?.kind === 'source' && (
        <DecisionSource
          workspace={workspace}
          conversations={chats}
          decision={modal.decision}
          onView={(source) => showTab('conversations', source)}
          onClose={close}
        />
      )}
      {modal?.kind === 'file' && (
        <DocumentDialog
          workspace={workspace}
          doc={modal.doc}
          example={entry.example}
          onSave={save}
          onClose={close}
          onExcerpt={modal.row ? (excerpt) => approve(modal.row!, excerpt) : undefined}
        />
      )}
      {modal?.kind === 'conversation' && (
        <ConversationExcerpt
          chat={modal.chat}
          onClose={close}
          onSelect={(excerpt) => approve(modal.row, excerpt)}
        />
      )}
      {modal?.kind === 'import' && (
        <ImportDialog current={workspace} onSave={save} onClose={close} />
      )}
      {modal?.kind === 'backup' && (
        <BackupDialog ensureCurrent={ensureCurrent} workspace={workspace} onClose={close} />
      )}
      {modal?.kind === 'preview' && (
        <BriefDialog
          ensureCurrent={ensureCurrent}
          generated={renderMarkdown(workspace, chats, selection)}
          draft={draft}
          onEdit={setDraft}
          onClose={close}
          {...target}
        />
      )}
      {modal?.kind === 'outdated' && (
        <Dialog title="Reopen before exporting" onClose={close}>
          <div className="dialog-body stack">
            <p role="alert">{modal.reason}</p>
            <p>
              Your brief selections were cleared. Reload and review the latest version before
              sharing or backing it up.
            </p>
            <button className="button primary" onClick={() => window.location.reload()}>
              Reload workspace
            </button>
          </div>
        </Dialog>
      )}
      {modal?.kind === 'memory' && (
        <Dialog title="Provider-native memory" onClose={close}>
          <div className="dialog-body stack">
            <p>
              RoveKit cannot inspect or transfer what a provider remembers outside these
              conversations. Review memory settings at the destination before starting a fresh
              session.
            </p>
            <p>
              If something important is missing, record it as a gap and review it before inclusion.
            </p>
            <button className="button" onClick={() => edit({ kind: 'gap' })}>
              Record a gap
            </button>
          </div>
        </Dialog>
      )}
    </main>
  )
}
