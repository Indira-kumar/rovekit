import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import { describe, expect, it, vi } from 'vitest'
import type fixture from '../fixtures/valid-v1.json'
import schema from '../schema/workspace-v1.schema.json'
import { parseSnapshot, serializeSnapshot } from '../src/core/backup'
import { decodeOriginal, makeOriginal } from '../src/core/bytes'
import {
  MAX_DOCUMENT,
  MAX_SNAPSHOT,
  type Conversation,
  type Snapshot,
  type Workspace,
} from '../src/core/model'

const valid = readFileSync(new URL('../fixtures/valid-v1.json', import.meta.url), 'utf8')
const broken = readFileSync(new URL('../fixtures/broken-v1.json', import.meta.url), 'utf8')

function sample(json = valid): Snapshot {
  return JSON.parse(json)
}

const matchesSchema = new Ajv({ strict: true }).compile(schema)

describe('published v1 schema', () => {
  it('accepts both fixtures structurally, including the one with a stale digest', () => {
    expect(matchesSchema(sample())).toBe(true)
    expect(matchesSchema(sample(broken))).toBe(true)
  })

  it('accepts an original at the limit without excessive regex recursion', async () => {
    const snapshot = sample()
    snapshot.workspace.documents[0]!.original = await makeOriginal(new Uint8Array(MAX_DOCUMENT))
    expect(matchesSchema(snapshot)).toBe(true)
  })

  it.each<[string, (w: Workspace) => void]>([
    ['an unexpected local field', (w) => Object.assign(w, { localId: 'no' })],
    ['a missing field', (w) => Reflect.deleteProperty(w, 'notes')],
    ['a blank ID', (w) => (w.decisions[0]!.id = ' ')],
    ['an invalid reference', (w) => (w.documents[1]!.reference!.index = -1)],
    ['incomplete source IDs', (w) => Reflect.deleteProperty(w.decisions[1]!.source!, 'messageId')],
    ['absent standalone bytes', (w) => (w.documents[0]!.original = null)],
    ['standalone extracted text', (w) => (w.documents[0]!.extractedText = 'x')],
    ['a standalone source digest', (w) => (w.documents[0]!.expectedSha256 = 'a'.repeat(64))],
    ['a bad digest', (w) => (w.documents[0]!.original!.sha256 = 'abc')],
    ['a bad alphabet', (w) => (w.documents[0]!.original!.base64 = '--')],
    ['oversized bytes', (w) => (w.documents[0]!.original!.size = MAX_DOCUMENT + 1)],
  ])('rejects %s in the schema and the app', async (_reason, edit) => {
    const json = changed(edit)
    expect(matchesSchema(JSON.parse(json))).toBe(false)
    await expect(parseSnapshot(json, parse)).rejects.toThrow()
  })
})

describe('portable originals', () => {
  it('explains how to enable file checks when Web Crypto is unavailable', async () => {
    vi.stubGlobal('crypto', {})
    try {
      await expect(makeOriginal(new Uint8Array())).rejects.toThrow(/Web Crypto.*localhost/)
      await expect(parseSnapshot(valid, parse)).rejects.toThrow(/Web Crypto.*localhost/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reproduces the fixture and detects the single changed byte independently', async () => {
    const guide = await makeOriginal(new TextEncoder().encode('Take a count every hour.\n'))
    expect(guide).toEqual(sample().workspace.documents[0]!.original)
    const damaged = sample(broken).workspace.documents[0]!.original!
    expect(damaged.size).toBe(guide.size)
    expect(createHash('sha256').update(decodeOriginal(damaged)).digest('hex')).not.toBe(
      damaged.sha256,
    )
  })

  it('encodes just the input view, including arbitrary binary data, before it changes', async () => {
    const data = new Uint8Array([11, 0, 255, 128, 34])
    const pending = makeOriginal(data.subarray(1, 4))
    data.fill(0)
    const original = await pending
    expect(original).toEqual({
      size: 3,
      base64: 'AP+A',
      sha256: createHash('sha256')
        .update(Buffer.from([0, 255, 128]))
        .digest('hex'),
    })
    expect(decodeOriginal(original)).toEqual(new Uint8Array([0, 255, 128]))
  })

  it('accepts empty files and the exact document limit, and rejects one byte more', async () => {
    for (const length of [0, MAX_DOCUMENT]) {
      const bytes = new Uint8Array(length).fill(0xe3)
      const original = await makeOriginal(bytes)
      expect(original.size).toBe(length)
      expect(original.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
      expect(Buffer.from(decodeOriginal(original)).equals(bytes)).toBe(true)
    }
    await expect(makeOriginal(new Uint8Array(MAX_DOCUMENT + 1))).rejects.toThrow(/5 MiB/)
  })

  it.each([
    ['Zg==', 0],
    ['Zg==', 2],
    ['Zg==', -1],
    ['Zg==', 1.5],
    ['Zg==', MAX_DOCUMENT + 1],
    ['Zg', 1],
    ['Zg =', 1],
    ['Zg\n\t', 1],
    ['Zh==', 1],
    ['????', 1],
  ])('rejects noncanonical base64 or damaged length %j, %i', (base64, size) => {
    expect(() => decodeOriginal({ base64, size, sha256: '' })).toThrow(/size|base64/i)
  })
})

// This fixture-only adapter lets us test the portable boundary without an importer.
type SampleConversation = (typeof fixture.workspace.conversations)[number]

function parse(input: unknown): Conversation {
  const raw = input as SampleConversation
  return {
    id: raw.uuid,
    title: raw.name,
    timestamp: raw.updated_at,
    raw,
    ambiguous: false,
    warnings: [],
    messages: raw.chat_messages.map((m) => ({
      id: m.uuid,
      parentId: m.parent_message_uuid,
      sender: m.sender,
      timestamp: m.created_at,
      text: m.text,
      files: m.attachments.map((a) => ({
        name: a.file_name,
        extractedText: a.extracted_content,
        expectedSha256: 'sha256' in a && typeof a.sha256 === 'string' ? a.sha256 : null,
      })),
    })),
  }
}

function changed(edit: (workspace: Workspace) => void): string {
  const value = sample()
  edit(value.workspace)
  return JSON.stringify(value)
}

describe('v1 snapshot recovery', () => {
  it('preserves selected raw content, portable IDs, missing documents and private fields', async () => {
    const before = sample()
    const raw = before.workspace.conversations[0]!
    raw.extra = { unsupported: ['<img src="data:,test">', { nested: true }] }
    const serialized = serializeSnapshot(before.workspace, before.snapshotAt)
    expect(serialized).toBe(JSON.stringify(before))
    const adapter = vi.fn(parse)
    const restored = await parseSnapshot(serialized, adapter)
    expect(adapter).toHaveBeenCalledExactlyOnceWith(raw)
    expect(restored).toEqual(before)
    expect(restored.workspace.documents[1]!.original).toBeNull()
    const again = JSON.parse(serializeSnapshot(restored.workspace))
    expect(new Date(again.snapshotAt).toISOString()).toBe(again.snapshotAt.replace('Z', '.000Z'))
    expect({ ...again, snapshotAt: before.snapshotAt }).toEqual(before)
  })

  it.each(['unknown', 'equal', 'different'])(
    'restores supplied bytes with %s source digest',
    async (kind) => {
      const replacement = await makeOriginal(new TextEncoder().encode('station,km\nOak,2\n'))
      const value = sample()
      const doc = value.workspace.documents[1]!
      doc.original = replacement
      if (kind !== 'unknown') {
        doc.expectedSha256 = kind === 'equal' ? replacement.sha256 : '1'.repeat(64)
        const raw = value.workspace.conversations[0] as SampleConversation
        Object.assign(raw.chat_messages[2]!.attachments[0]!, { sha256: doc.expectedSha256 })
      }
      const restored = await parseSnapshot(
        serializeSnapshot(value.workspace, value.snapshotAt),
        parse,
      )
      expect(restored).toEqual(value)
      const [guide, waypoints] = restored.workspace.documents
      expect(Buffer.from(decodeOriginal(guide!.original!)).toString()).toBe(
        'Take a count every hour.\n',
      )
      expect(Buffer.from(decodeOriginal(waypoints!.original!)).toString()).toBe(
        'station,km\nOak,2\n',
      )
    },
  )

  it('restores a workspace with manual records and no conversations', async () => {
    const json = changed((w) => {
      w.conversations = []
      w.documents = []
      w.decisions = [{ id: 'manual', source: null, supersededBy: null, text: 'Take a walk.' }]
      w.gaps = [{ id: 'weather', documentId: null, text: 'Check the forecast.' }]
      w.instructions = w.state = w.goal = w.nextTask = ''
    })
    const adapter = vi.fn(parse)
    expect(await parseSnapshot(json, adapter)).toEqual(JSON.parse(json))
    expect(adapter).not.toHaveBeenCalled()
  })

  it('scopes message IDs to a conversation even for IDs resembling object properties', async () => {
    const value = sample()
    const w = value.workspace
    const raw = w.conversations[0] as SampleConversation
    const other = { ...raw, uuid: '__proto__', chat_messages: [raw.chat_messages[0]!] }
    w.conversations.push(other)
    w.decisions[0]!.source!.conversationId = other.uuid
    expect(await parseSnapshot(JSON.stringify(value), parse)).toEqual(value)

    // The second decision's message exists only in the first conversation.
    w.decisions[1]!.source!.conversationId = other.uuid
    await expect(parseSnapshot(JSON.stringify(value), parse)).rejects.toThrow(
      /decisions\[1\].*message/,
    )
    other.chat_messages.push(raw.chat_messages[0]!)
    await expect(parseSnapshot(JSON.stringify(value), parse)).rejects.toThrow(
      /Duplicate message ID/,
    )
  })

  it('uses the adapter index to distinguish two equal file names in the same message', async () => {
    const value = sample()
    const w = value.workspace
    const raw = w.conversations[0] as SampleConversation
    const message = raw.chat_messages[2]!
    const doc = w.documents[1]!
    const extra = { file_name: doc.name, extracted_content: 'station,km\nPine,5\n' }
    message.attachments = [extra, ...message.attachments]
    doc.reference!.index = 1
    w.documents.push({
      ...doc,
      id: 'pine',
      extractedText: extra.extracted_content,
      reference: { ...doc.reference!, index: 0 },
    })
    expect(await parseSnapshot(JSON.stringify(value), parse)).toEqual(value)

    doc.reference!.index = 0
    w.documents[2]!.reference!.index = 1
    await expect(parseSnapshot(JSON.stringify(value), parse)).rejects.toThrow(
      /differs from its source/,
    )
  })

  it('checks a long supersession chain without recursive calls', async () => {
    const json = changed((w) => {
      w.decisions = Array.from({ length: 15_000 }, (_, i) => ({
        id: String(i),
        text: 'Choice',
        source: null,
        supersededBy: i === 14_999 ? null : String(i + 1),
      }))
    })
    expect((await parseSnapshot(json, parse)).workspace.decisions).toHaveLength(15_000)
  })

  it('honors the full 25 MiB restore limit in UTF-8 and measures before parsing', async () => {
    const snapshot = sample()
    const { workspace, snapshotAt } = snapshot
    workspace.state = 'é'
    const remaining = MAX_SNAPSHOT - Buffer.byteLength(JSON.stringify(snapshot))
    workspace.state += 'x'.repeat(remaining)
    const full = serializeSnapshot(workspace, snapshotAt)
    expect(Buffer.byteLength(full)).toBe(MAX_SNAPSHOT)
    expect((await parseSnapshot(full, parse)).workspace.state.length).toBe(remaining + 1)
    workspace.state += 'x'
    expect(() => serializeSnapshot(workspace, snapshotAt)).toThrow(/25 MiB/)
    const adapter = vi.fn(parse)
    await expect(parseSnapshot(full + '!', adapter)).rejects.toThrow(/25 MiB/)
    expect(adapter).not.toHaveBeenCalled()
  })
})

describe('invalid backups', () => {
  it('checks later originals even after a valid file', async () => {
    const json = changed((w) => {
      w.documents[1]!.original = { ...w.documents[0]!.original!, sha256: 'f'.repeat(64) }
    })
    await expect(parseSnapshot(json, parse)).rejects.toThrow(/documents\[1\].*digest mismatch/)
  })

  it('rejects damaged bytes, invalid JSON and unsupported versions without disclosing input', async () => {
    await expect(parseSnapshot(broken, parse)).rejects.toThrow(
      /documents\[0\].*SHA-256 digest mismatch/,
    )
    await expect(parseSnapshot('{"PRIVATE_bad":', parse)).rejects.toThrow(/^Invalid JSON\.[^_]+$/)
    await expect(parseSnapshot('{"version":2}', parse)).rejects.toThrow(/unsupported.*version/i)
    await expect(
      parseSnapshot(valid, () => {
        throw new Error('PRIVATE_text')
      }),
    ).rejects.toThrow(/^Invalid backup at conversations\[0\]\.[^_]+$/)
  })

  it.each([
    '2025-02-29T00:00:00.000Z',
    '2026-02-30T00:00:00Z',
    '2026-01-01T24:00:00Z',
    'yesterday',
    '',
  ])('checks snapshotAt %j', async (snapshotAt) => {
    await expect(parseSnapshot(JSON.stringify({ ...sample(), snapshotAt }), parse)).rejects.toThrow(
      /snapshotAt/,
    )
  })

  it.each(['decisions', 'notes', 'documents', 'gaps', 'dependencies', 'conversations'] as const)(
    'rejects duplicate IDs in %s',
    async (key) => {
      const json = changed((w) => {
        Object.assign(w, { [key]: [...w[key], w[key][0]] })
      })
      await expect(parseSnapshot(json, parse)).rejects.toThrow(/duplicate/i)
    },
  )

  it.each<[string, (w: Workspace) => void, RegExp]>([
    ['a blank ID', (w) => (w.id = '   '), /workspace.id/],
    ['missing fields', (w) => Reflect.deleteProperty(w, 'instructions'), /instructions/],
    ['a local storage key', (w) => Object.assign(w, { localKey: 'private' }), /unexpected field/i],
    ['a wrong collection type', (w) => Object.assign(w, { notes: {} }), /notes/],
    ['an invalid conversation', (w) => (w.conversations = [{}]), /conversations/],
    ['a missing message', (w) => (w.decisions[0]!.source!.messageId = 'unknown'), /message/],
    [
      'a missing conversation',
      (w) => (w.decisions[0]!.source!.conversationId = 'unknown'),
      /conversation/,
    ],
    ['an invalid source', (w) => Object.assign(w.decisions[0]!.source!, { index: 1 }), /source/],
    ['a self link', (w) => (w.decisions[0]!.supersededBy = 'send'), /cycle/],
    ['a supersession cycle', (w) => (w.decisions[1]!.supersededBy = 'send'), /cycle/],
    ['a dangling decision', (w) => (w.decisions[0]!.supersededBy = 'unknown'), /unknown decision/],
    ['a dangling gap', (w) => (w.gaps[0]!.documentId = 'unknown'), /unknown document/],
    ['a dangling reference', (w) => (w.documents[1]!.reference!.messageId = 'unknown'), /missing/],
    ['a negative file index', (w) => (w.documents[1]!.reference!.index = -1), /index/],
    ['a fractional index', (w) => (w.documents[1]!.reference!.index = 0.5), /index/],
    ['a missing file index', (w) => (w.documents[1]!.reference!.index = 1), /index/],
    [
      'a reused file index',
      (w) => w.documents.push({ ...w.documents[1]!, id: 'duplicate' }),
      /already linked/,
    ],
    ['an untracked reference', (w) => w.documents.pop(), /no document record/],
    ['a renamed reference', (w) => (w.documents[1]!.name = 'other'), /source/],
    ['changed extracted text', (w) => (w.documents[1]!.extractedText = ''), /source/],
    ['a forged source hash', (w) => (w.documents[1]!.expectedSha256 = '0'.repeat(64)), /source/],
    ['a missing attachment', (w) => (w.documents[0]!.original = null), /attachment/],
    [
      'a standalone expected hash',
      (w) => (w.documents[0]!.expectedSha256 = '0'.repeat(64)),
      /attachment/,
    ],
    ['standalone extracted text', (w) => (w.documents[0]!.extractedText = 'other'), /attachment/],
    ['an oversized original', (w) => (w.documents[0]!.original!.size = MAX_DOCUMENT + 1), /5 MiB/],
    ['a false size', (w) => w.documents[0]!.original!.size++, /size/],
    ['a malformed digest', (w) => (w.documents[0]!.original!.sha256 = 'xx'), /SHA-256/],
    ['malformed bytes', (w) => (w.documents[0]!.original!.base64 = '!'.repeat(36)), /base64/],
  ])('rejects %s', async (_reason, edit, expected) => {
    await expect(parseSnapshot(changed(edit), parse)).rejects.toThrow(expected)
  })
})

it('re-exports a full v1 file even when the source used whole-second precision', async () => {
  const value = sample()
  value.snapshotAt = '2026-06-05T17:00:00Z'
  value.workspace.state = ''
  value.workspace.state = 'x'.repeat(MAX_SNAPSHOT - Buffer.byteLength(JSON.stringify(value)))
  const json = JSON.stringify(value)
  expect(Buffer.byteLength(json)).toBe(MAX_SNAPSHOT)
  const parsed = await parseSnapshot(json, parse)
  const next = serializeSnapshot(parsed.workspace)
  expect(Buffer.byteLength(next)).toBeLessThanOrEqual(MAX_SNAPSHOT)
  expect(JSON.parse(next).workspace.state.length).toBe(value.workspace.state.length)
})
