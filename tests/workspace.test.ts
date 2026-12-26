import { expect, test } from 'vitest'
import {
  addDecision,
  attach,
  counts,
  createWorkspace,
  editDecision,
  reconnect,
  saveDependency,
  saveGap,
  saveNote,
  supersede,
  updateContext,
} from '../src/core/workspace'

test('a later decision keeps the old evidence intact and can itself be revised', () => {
  const source = { conversationId: 'design', messageId: 'one' }
  const first = addDecision(createWorkspace('Garden'), 'PostgreSQL', source)
  const prior = first.decisions[0]!
  const second = addDecision(first, 'SQLite', { ...source, messageId: 'two' }, prior.id)
  const current = second.decisions[1]!
  expect(counts(second).active).toBe(1)
  expect(prior.supersededBy).toBeNull()
  expect(second.decisions[0]).toEqual({ ...prior, source, supersededBy: current.id })
  expect(editDecision(second, current.id, 'SQLite offline').decisions[1]).toEqual({
    ...current,
    text: 'SQLite offline',
  })
  expect(() => supersede(second, current.id, prior.id)).toThrow()
  expect(() => supersede(second, current.id, current.id)).toThrow()
})

test('titles are for display and can never merge two projects', () => {
  const a = createWorkspace('Garden')
  const b = createWorkspace('Garden')
  expect(a.id).not.toBe(b.id)
  expect(() => createWorkspace('  ')).toThrow()
  expect(updateContext(a, { ...b, title: ' Orchard ', goal: 'Offline' })).toEqual({
    ...a,
    title: 'Orchard',
    goal: 'Offline',
  })
})

test('a supplied file keeps its reference and any earlier gap in the archive', () => {
  const file = {
    id: 'one',
    name: 'inventory.csv',
    extractedText: 'plot',
    expectedSha256: null,
    reference: { conversationId: 'design', messageId: 'two', index: 0 },
    original: null,
  }
  const empty = {
    size: 0,
    base64: '',
    sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  }
  const initial = attach({ ...createWorkspace('Garden'), documents: [file] }, 'rules.md', empty)
  const withGap = saveGap(initial, 'Locate inventory', file.id)
  expect(counts(withGap)).toMatchObject({ available: 1, missing: 1 })
  const fixed = reconnect(withGap, file.id, empty)
  expect(counts(fixed)).toMatchObject({ available: 2, missing: 0 })
  expect(fixed.documents[0]).toEqual({ ...file, original: empty })
  expect(fixed.gaps).toEqual(withGap.gaps)
  expect(() => saveGap(fixed, 'Inventory', file.id)).toThrow()
  expect(() => reconnect(initial, initial.documents[1]!.id, empty)).toThrow()
})

test('notes and setup instructions are editable without changing their IDs', () => {
  const draft = saveDependency(saveNote(createWorkspace('Garden'), 'Offline'), 'Calendar', '')
  const next = saveDependency(
    saveNote(draft, 'Draft', draft.notes[0]!.id),
    'Calendar',
    'Connect',
    draft.dependencies[0]!.id,
  )
  expect(next.notes).toEqual([{ ...draft.notes[0], text: 'Draft' }])
  expect(next.dependencies).toEqual([{ ...draft.dependencies[0], instructions: 'Connect' }])
})
