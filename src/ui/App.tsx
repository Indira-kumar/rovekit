import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, CircleHelp, X } from 'lucide-react'
import mark from '../../assets/mark.svg'
import {
  deleteWorkspace,
  listEntries,
  loadWorkspace,
  saveWorkspace,
  type Entry,
  type LocalWorkspace,
} from '../browser/storage'
import { createOrchard } from '../core/orchard'
import { errorMessage, Problem, useAction } from './common'
import { Help } from './Help'
import { Home } from './Home'
import { ImportDialog } from './ImportDialog'
import { RestoreDialog, Restored } from './RestoreDialog'
import { WorkspaceView } from './WorkspaceView'

type Modal = 'new' | 'restore' | 'restored' | 'help' | null

export function App() {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [current, setCurrent] = useState<LocalWorkspace | null>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [notice, setNotice] = useState('')
  const { run, error, busy, setError } = useAction()
  const routeRevision = useRef(0)
  const close = () => setModal(null)

  // Browser history contains only a local random key. Never put workspace
  // titles, source IDs, search terms or the handoff draft in a URL.
  useEffect(() => {
    async function load() {
      const token = ++routeRevision.current
      const key = window.location.hash.slice(1)
      setModal(null)
      setNotice('')
      setError('')
      setCurrent(null)
      setEntries(null)
      // A direct link should never flash unrelated workspace names while
      // its conversations and files load.
      if (key) {
        try {
          const local = await loadWorkspace(key)
          if (token === routeRevision.current) setCurrent(local)
          return
        } catch (err) {
          if (token !== routeRevision.current) return
          setError(errorMessage(err))
        }
      }
      try {
        const library = await listEntries()
        if (token === routeRevision.current) setEntries(library)
      } catch (err) {
        if (token === routeRevision.current) setError(errorMessage(err))
      }
    }
    void load()
    window.addEventListener('hashchange', load)
    return () => {
      routeRevision.current++
      window.removeEventListener('hashchange', load)
    }
  }, [setError])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const page = modal === 'restored' ? null : (current?.entry.key ?? (entries && 'home'))
  useEffect(() => {
    if (!page) return
    window.scrollTo(0, 0)
    if (!document.querySelector('dialog[open]')) {
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
    }
  }, [page])

  const enter = (local: LocalWorkspace, message = '', restored = false) => {
    routeRevision.current++
    window.history.pushState(null, '', '#' + local.entry.key)
    setCurrent(local)
    setModal(restored ? 'restored' : null)
    setError('')
    setNotice(message)
  }

  return (
    <>
      <a
        href="#main"
        className="skip"
        onClick={(e) => {
          e.preventDefault()
          document.querySelector<HTMLElement>('h1')?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="topbar">
        <div className="container topbar-content">
          <a className="brand" href="#" aria-label="RoveKit workspaces">
            <img src={mark} alt="" />
            RoveKit
          </a>
          <div className="topbar-tools">
            <span className="local-status">Local only</span>
            <button className="text-button" onClick={() => setModal('help')}>
              <CircleHelp /> Help
            </button>
          </div>
        </div>
      </header>
      {error && (
        <div className="container app-error">
          <Problem>{error}</Problem>
        </div>
      )}
      {current ? (
        <WorkspaceView
          key={current.entry.key}
          local={current}
          onSave={async (workspace, message) => {
            const next = await saveWorkspace(workspace, current.entry)
            if (window.location.hash === '#' + current.entry.key) {
              setCurrent(next)
              setNotice(message)
            }
          }}
          notify={setNotice}
        />
      ) : entries ? (
        <Home
          entries={entries}
          busy={busy}
          onOpen={(entry) => void run(async () => enter(await loadWorkspace(entry.key)))}
          onDelete={async (entry) => {
            await deleteWorkspace(entry)
            setEntries(await listEntries())
            setNotice('Workspace deleted from this browser.')
          }}
          onExample={() =>
            void run(async () =>
              enter(await saveWorkspace(await createOrchard(), undefined, { example: true })),
            )
          }
          onCreate={() => setModal('new')}
          onRestore={() => setModal('restore')}
        />
      ) : (
        !error && (
          <p role="status" className="container">
            Opening local workspaces…
          </p>
        )
      )}
      {modal === 'new' && (
        <ImportDialog
          onSave={async (workspace, message) => enter(await saveWorkspace(workspace), message)}
          onClose={close}
        />
      )}
      {modal === 'restore' && (
        <RestoreDialog
          onClose={close}
          onRestore={async (snapshot) => {
            const copy = await saveWorkspace(snapshot.workspace, undefined, {
              restoredFrom: snapshot.snapshotAt,
            })
            enter(copy, '', true)
          }}
        />
      )}
      {modal === 'restored' && current?.entry.restoredFrom && (
        <Restored
          workspace={current.workspace}
          snapshotAt={current.entry.restoredFrom}
          onClose={close}
        />
      )}
      {modal === 'help' && <Help onClose={close} />}
      {notice && (
        <div role="status" className="notice">
          <CheckCircle2 />
          {notice}
          <button className="icon-button" aria-label="Dismiss" onClick={() => setNotice('')}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
