import { serializeSnapshot } from '../core/backup'
import type { Workspace } from '../core/model'
import { counts } from '../core/workspace'

// Listing large backups must not read every conversation and file into memory.
export interface Entry {
  key: string
  revision: number
  updatedAt: string
  restoredFrom: string | null
  example: boolean
  title: string
  counts: ReturnType<typeof counts>
}

export interface LocalWorkspace {
  entry: Entry
  workspace: Workspace
}

const UNAVAILABLE = 'Browser storage is unavailable. Allow site storage and reopen RoveKit.'
const CHANGED = 'This workspace changed in another tab. Reopen it to use the latest version.'
const FULL = 'Browser storage is full. Back up existing workspaces, free local space and try again.'

function storageError(error?: DOMException | null) {
  return new Error(error?.name === 'QuotaExceededError' ? FULL : UNAVAILABLE)
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('rovekit', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries', { keyPath: 'key' })
      request.result.createObjectStore('workspaces')
    }
    request.onerror = () => reject(storageError(request.error))
    request.onblocked = () => reject(new Error('Close other RoveKit tabs and try again.'))
    request.onsuccess = () => resolve(request.result)
  })
}

export async function listEntries(): Promise<Entry[]> {
  const db = await open()
  try {
    return await new Promise<Entry[]>((resolve, reject) => {
      const request = db.transaction('entries').objectStore('entries').getAll()
      request.onerror = () => reject(storageError(request.error))
      request.onsuccess = () =>
        resolve(request.result.sort((a: Entry, b: Entry) => b.updatedAt.localeCompare(a.updatedAt)))
    })
  } finally {
    db.close()
  }
}

export async function loadWorkspace(key: string): Promise<LocalWorkspace> {
  const db = await open()
  try {
    return await new Promise<LocalWorkspace>((resolve, reject) => {
      const tx = db.transaction(['entries', 'workspaces'])
      const entry = tx.objectStore('entries').get(key)
      const workspace = tx.objectStore('workspaces').get(key)
      tx.onabort = () => reject(storageError(tx.error))
      tx.oncomplete = () => {
        if (!entry.result || !workspace.result) {
          reject(new Error('Workspace unavailable. It may have been deleted from this browser.'))
        } else {
          resolve({ entry: entry.result, workspace: workspace.result })
        }
      }
    })
  } finally {
    db.close()
  }
}

// Check just the summary before exporting. Another tab may have edited or
// deleted this copy while a draft or an export dialog was open.
export async function requireCurrent(entry: Entry): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction('entries').objectStore('entries').get(entry.key)
      request.onerror = () => reject(storageError(request.error))
      request.onsuccess = () => {
        if (request.result?.revision === entry.revision) resolve()
        else reject(new Error(CHANGED))
      }
    })
  } finally {
    db.close()
  }
}

// Compare the revision and write both stores in one transaction. A stale tab
// cannot overwrite a newer revision or resurrect a deleted workspace.
async function commit(entry: Entry, workspace?: Workspace): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['entries', 'workspaces'], 'readwrite')
      const library = tx.objectStore('entries')
      const data = tx.objectStore('workspaces')
      const request = library.get(entry.key)
      let conflict = false
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(conflict ? new Error(CHANGED) : storageError(tx.error))
      request.onsuccess = () => {
        const previous: Entry | undefined = request.result
        if ((previous?.revision ?? 0) !== entry.revision - 1) {
          conflict = true
          tx.abort()
        } else if (workspace) {
          library.put(entry)
          data.put(workspace, entry.key)
        } else {
          library.delete(entry.key)
          data.delete(entry.key)
        }
      }
    })
  } finally {
    db.close()
  }
}

export async function saveWorkspace(
  workspace: Workspace,
  previous?: Entry,
  origin?: { restoredFrom?: string; example?: boolean },
): Promise<LocalWorkspace> {
  // Check the actual UTF-8 backup size before starting any writes.
  serializeSnapshot(workspace)
  const entry: Entry = {
    key: previous?.key ?? crypto.randomUUID(),
    revision: (previous?.revision ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    restoredFrom: previous?.restoredFrom ?? origin?.restoredFrom ?? null,
    example: previous?.example ?? origin?.example ?? false,
    title: workspace.title,
    counts: counts(workspace),
  }
  await commit(entry, workspace)
  return { entry, workspace }
}

export function deleteWorkspace(entry: Entry) {
  return commit({ ...entry, revision: entry.revision + 1 })
}
