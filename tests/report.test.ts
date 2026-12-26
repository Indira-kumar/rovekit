import { expect, test } from 'vitest'
import type { Conversation, Workspace } from '../src/core/model'
import { buildReport } from '../src/core/report'
import { counts } from '../src/core/workspace'

const raw = { uuid: 'chat', account: 'ACCOUNT_192' }
const source = { conversationId: 'chat', messageId: 'message' }
const original = {
  base64: 'YWJj',
  size: 3,
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}
const chat: Conversation = {
  id: raw.uuid,
  title: 'Booking rules',
  timestamp: null,
  messages: [
    {
      id: source.messageId,
      parentId: null,
      sender: 'human',
      timestamp: null,
      text: 'HISTORY_578. Adjacent bookings are valid.',
      files: [],
    },
  ],
  warnings: [],
  ambiguous: false,
  raw,
}
const plots = {
  id: 'plots',
  name: 'plots.csv',
  reference: { ...source, index: 0 },
  extractedText: 'Plot A, EXTRACT_298',
  expectedSha256: null,
  original: null,
}
const workspace: Workspace = {
  id: 'orchard',
  title: 'Orchard',
  goal: 'Build an offline booking app.',
  instructions: 'Use half-open intervals.',
  state: 'The schedule view is ready.',
  nextTask: 'Prevent overlapping reservations.',
  conversations: [raw],
  decisions: [
    { id: 'first', text: 'Use PostgreSQL.', source, supersededBy: 'now' },
    { id: 'now', text: 'Use SQLite.', source, supersededBy: null },
  ],
  documents: [
    { ...plots, id: 'rules', name: 'rules.md', reference: null, extractedText: '', original },
    plots,
  ],
  gaps: [{ id: 'inventory', text: 'Plot inventory missing.', documentId: 'plots' }],
  notes: [{ id: 'note', text: 'PRIVATE_482' }],
  dependencies: [{ id: 'calendar', name: 'Calendar integration', instructions: '' }],
}

test('reports each actual record, the populated fields and the native memory limitation', () => {
  const rows = buildReport(workspace, [chat], new Map())
  expect(rows).toHaveLength(13)
  expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length)
  expect(
    rows.every((row) => row.label && row.reason && row.action && row.backup && row.handoff),
  ).toBe(true)
  expect(rows.some((row) => row.included)).toBe(false)
  expect(JSON.stringify(rows)).not.toMatch(/PRIVATE_482|ACCOUNT_192|HISTORY_578|EXTRACT_298|YWJj/)
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
  expect(byKey['goal:orchard']).toMatchObject({ label: 'Project & goal', selectable: true })
  expect(byKey['decision:now']).toMatchObject({
    id: 'now',
    backup: 'Preserved',
    action: 'View source',
    selectable: true,
  })
  expect(byKey['decision:first']).toMatchObject({
    backup: 'Preserved',
    handoff: 'Excluded',
    action: 'Inspect history',
    selectable: false,
  })
  expect(byKey['conversation:chat']).toMatchObject({
    backup: 'Preserved',
    handoff: 'Excluded',
    selectable: true,
  })
  expect(byKey['document:rules']).toMatchObject({
    backup: 'Original retained',
    handoff: 'Excluded',
    selectable: false,
  })
  expect(byKey['document:plots']).toMatchObject({
    backup: 'Reference only',
    handoff: 'Original missing',
    action: 'Locate original',
    selectable: true,
  })
  expect(byKey['note:note']).toMatchObject({ backup: 'Preserved', selectable: false })
  expect(byKey['dependency:calendar']).toMatchObject({
    backup: 'Description only',
    handoff: 'Manual setup',
    selectable: false,
  })
  expect(byKey['memory:orchard']).toMatchObject({
    backup: 'Unknown',
    handoff: 'Unverified',
    selectable: false,
  })
})

test('only whole fields accept an empty approval, even if every key is supplied', () => {
  const all = buildReport(workspace, [chat], new Map())
  const selection = new Map(all.map((row) => [row.key, '']))
  const rows = buildReport(workspace, [chat], selection)
  expect(rows.filter((row) => row.included).map((row) => row.key)).toEqual([
    'goal:orchard',
    'instructions:orchard',
    'state:orchard',
    'nextTask:orchard',
    'decision:now',
    'gap:inventory',
  ])
  expect(rows.every((row) => !row.included || row.handoff === 'Included')).toBe(true)
  expect(selection.size).toBe(all.length)
})

test('selectable excerpts do not imply transfer of a conversation or a file', () => {
  const selection = new Map([
    ['conversation:chat', 'Adjacent bookings'],
    ['document:plots', 'Plot A'],
    ['document:rules', original.base64],
    ['decision:now', 'Use SQLite.'],
  ])
  const rows = buildReport(workspace, [chat], selection)
  expect(rows.filter((row) => row.included).map((row) => row.key)).toEqual([
    'conversation:chat',
    'document:plots',
  ])
  expect(rows.find((row) => row.kind === 'document' && row.id === 'plots')).toMatchObject({
    handoff: 'Excerpt included',
    backup: 'Reference only',
    action: 'Locate original',
  })
  const changed = { ...chat, messages: [] }
  expect(
    buildReport(workspace, [changed], selection).find((row) => row.kind === 'conversation'),
  ).toMatchObject({
    selectable: false,
    included: false,
  })
})

test.each([
  [null, 'User supplied', false],
  ['0'.repeat(64), 'User supplied', true],
  [original.sha256, 'Digest match', false],
] as const)(
  'recalculates a reconnected file and its gap with prior digest %s',
  (expectedSha256, backup, missing) => {
    const selection = new Map([['gap:inventory', '']])
    const before = buildReport(workspace, [chat], selection)
    const reconnected = { ...workspace, documents: [{ ...plots, original, expectedSha256 }] }
    const after = buildReport(reconnected, [chat], selection)
    expect(before.find((row) => row.kind === 'gap')).toMatchObject({
      selectable: true,
      included: true,
    })
    expect(after.find((row) => row.kind === 'document')).toMatchObject({
      backup,
      handoff: missing ? 'Original missing' : 'Excluded',
      action: 'Review a text excerpt',
    })
    expect(after.find((row) => row.kind === 'gap')).toMatchObject({
      selectable: missing,
      included: missing,
      backup: 'Preserved',
    })
    expect(JSON.stringify(after).includes('Plot inventory missing.')).toBe(missing)
    expect(counts(reconnected)).toMatchObject({ available: 1, missing: missing ? 1 : 0 })
  },
)
