import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parseSnapshot, serializeSnapshot } from '../src/core/backup'
import { decodeOriginal, makeOriginal } from '../src/core/bytes'
import { claude } from '../src/core/claude'
import { renderMarkdown } from '../src/core/markdown'
import { createOrchard } from '../src/core/orchard'
import { buildReport } from '../src/core/report'
import { counts, reconnect } from '../src/core/workspace'

test('Orchard recovers before and after reconnection, including the exact original bytes', async () => {
  const initial = await createOrchard()
  const first = serializeSnapshot(initial)
  expect(first).not.toContain('OTHER_WORKSPACE_917')
  expect(first).toContain('PRIVATE_482')
  const { workspace } = await parseSnapshot(first, claude.parse)
  expect(workspace).toEqual(initial)
  expect(counts(workspace)).toEqual({ conversations: 2, available: 1, missing: 1, active: 1 })
  expect(workspace.documents.find((d) => d.name === 'plots.csv')?.original).toBeNull()
  const inventory = workspace.documents.find((d) => d.name === 'plots.csv')!
  const bytes = readFileSync('public/examples/plots.csv')
  const fixed = reconnect(workspace, inventory.id, await makeOriginal(bytes))
  const second = await parseSnapshot(serializeSnapshot(fixed), claude.parse)
  expect(counts(second.workspace)).toEqual({ ...counts(workspace), available: 2, missing: 0 })
  for (const file of second.workspace.documents) {
    const expected = file.name === 'plots.csv' ? bytes : readFileSync('fixtures/rules.md')
    expect(Buffer.from(decodeOriginal(file.original!))).toEqual(expected)
  }
  expect(JSON.parse(serializeSnapshot(second.workspace)).workspace).toEqual(fixed)
  expect((await parseSnapshot(first, claude.parse)).workspace).toEqual(initial)
})

test('five explicit approvals leave the archive, obsolete proposal and notes behind', async () => {
  const workspace = await createOrchard()
  const conversations = workspace.conversations.map(claude.parse)
  const selection = new Map<string, string>()
  expect(renderMarkdown(workspace, conversations, selection)).toBe('')
  for (const row of buildReport(workspace, conversations, selection)) {
    if (
      row.selectable &&
      ['goal', 'instructions', 'decision', 'nextTask', 'gap'].includes(row.kind)
    ) {
      selection.set(row.key, '')
    }
  }
  expect(selection.size).toBe(5)
  const brief = renderMarkdown(workspace, conversations, selection)
  expect(brief).toContain('Orchard')
  expect(brief).toContain(workspace.goal)
  expect(brief).toContain('SQLite')
  expect(brief).toContain('half-open intervals')
  expect(brief).toContain('Adjacent bookings are valid')
  expect(brief).toContain(workspace.nextTask)
  expect(brief).toContain('synthetic plot IDs')
  expect(brief).not.toMatch(/OTHER_WORKSPACE_917|PRIVATE_482|PostgreSQL|calendar|base64/i)
  const inventory = workspace.documents.find((d) => d.name === 'plots.csv')!
  const fixed = reconnect(
    workspace,
    inventory.id,
    await makeOriginal(readFileSync('public/examples/plots.csv')),
  )
  expect(renderMarkdown(fixed, conversations, selection)).not.toContain('synthetic plot IDs')
})

test('restore rechecks the numeric limits on raw metadata', async () => {
  const json = serializeSnapshot(await createOrchard())
  const changed = json.replace('"chat_messages":', '"external":9007199254740993,"chat_messages":')
  await expect(parseSnapshot(changed, claude.parse)).rejects.toThrow(/integers.*strings/i)
})
