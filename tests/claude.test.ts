import { describe, expect, it, vi } from 'vitest'
import fixture from '../fixtures/claude-variant.json' with { type: 'json' }
import { claude, mergeConversations } from '../src/core/claude'
import { MAX_IMPORT, MiB } from '../src/core/model'
import type { Workspace } from '../src/core/model'

const first = fixture[0]!
const example = JSON.stringify(fixture)
const message = { uuid: 'm1', sender: 'human', text: 'A synthetic message.' }
const chat = { uuid: 'c1', name: 'Synthetic', chat_messages: [message] }

function workspace(): Workspace {
  return {
    id: 'local-map',
    title: 'Museum map',
    goal: '',
    instructions: '',
    state: '',
    nextTask: '',
    conversations: [],
    decisions: [],
    documents: [],
    notes: [{ id: 'note', text: 'Keep this private.' }],
    gaps: [],
    dependencies: [],
  }
}

describe('experimental Claude adapter', () => {
  it('keeps selected raw data separate from its text and reference projection', () => {
    const conversations = claude.preview(example)
    expect(conversations.map(({ raw }) => raw)).toStrictEqual(fixture)
    expect(conversations[0]).toStrictEqual(claude.parse(first))
    expect(conversations[0]).toMatchObject({
      id: 'synthetic-map',
      title: 'Museum map',
      timestamp: first.updated_at,
      ambiguous: true,
    })
    const { messages, warnings } = conversations[0]!
    expect(messages[0]).toStrictEqual({
      id: 'start',
      parentId: null,
      sender: 'human',
      timestamp: '2026-03-02T08:01:00Z',
      text: 'Plan a museum map.\nShow all entrances.',
      files: [
        {
          name: 'key.txt',
          extractedText: '',
          expectedSha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        },
        { name: 'doors.csv', extractedText: 'door,floor\nWest,1', expectedSha256: null },
      ],
    })
    expect(
      messages.slice(1).map(({ id, parentId, sender, text }) => [id, parentId, sender, text]),
    ).toEqual([
      ['choice-a', 'start', 'assistant', 'Start at the west entrance.'],
      ['choice-b', 'start', 'assistant', 'Start at the east entrance.'],
    ])
    for (const kind of ['conversation', 'message', 'file', 'content block', 'branches']) {
      expect(warnings.some((warning) => warning.includes(kind))).toBe(true)
    }
    expect(conversations[1]).toMatchObject({
      timestamp: '2026-03-05T09:00:00Z',
      ambiguous: false,
      warnings: [],
    })
  })

  it('normalizes ISO timestamps only for display and preserves unknown date strings', () => {
    const raw = {
      ...chat,
      updated_at: '2026-03-02t08:01:00z',
      chat_messages: [
        { ...message, created_at: '2026-03-02T13:31:00.123456+05:30' },
        { ...message, uuid: 'm2', parent_message_uuid: 'm1', created_at: 'bad' },
      ],
    }
    const [result] = claude.preview(JSON.stringify([raw]))
    expect(result?.timestamp).toBe('2026-03-02T08:01:00Z')
    expect(result?.messages.map((m) => m.timestamp)).toEqual([
      '2026-03-02T13:31:00.123+05:30',
      null,
    ])
    expect(result?.warnings).toEqual([expect.stringMatching(/timestamp/)])
    expect(result?.raw).toStrictEqual(raw)
  })

  it('uses legacy text only when no text blocks are present and skips unnamed files', () => {
    const result = claude.parse({
      ...chat,
      name: '',
      chat_messages: [
        { ...message, content: [{ type: 'text', text: '' }], files: null },
        {
          ...message,
          uuid: 'm2',
          parent_message_uuid: 'm1',
          content: [{ type: 'tool', text: 'Not a text block.' }],
          updated_at: '2026-01-01T00:00:00Z',
          files: [{}, { file_name: '  ' }, { file_name: 'part.txt', extracted_content: null }],
        },
      ],
    })
    expect(result.title).toBe('Untitled conversation')
    expect(result.messages[0]?.text).toBe('')
    expect(result.messages[1]).toMatchObject({
      text: message.text,
      timestamp: '2026-01-01T00:00:00Z',
      files: [{ name: 'part.txt', extractedText: '', expectedSha256: null }],
    })
    expect(result.warnings).toHaveLength(2)
  })

  it('keeps HTML, URLs, property-like IDs and unknown keys inert and out of diagnostics', () => {
    const text = '<img src="https://example.invalid/private" onerror="alert(1)">'
    const raw = {
      ...chat,
      uuid: '__proto__',
      name: text,
      ['__proto__']: { tainted: true },
      [text]: { type: 'synthetic' },
      chat_messages: [{ ...message, uuid: 'constructor', text, files: [{ file_name: text }] }],
    }
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    try {
      const [result] = claude.preview(JSON.stringify([raw]))
      expect(result?.raw).toStrictEqual(raw)
      expect(result?.messages[0]?.text).toBe(text)
      expect(result?.messages[0]?.files[0]?.name).toBe(text)
      expect(result?.warnings.join(' ')).not.toContain(text)
      expect(Object.prototype).not.toHaveProperty('tainted')
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('allows empty arrays and conversations without guessing missing content', () => {
    expect(claude.preview('[]')).toEqual([])
    expect(claude.parse({ ...chat, chat_messages: [] })).toMatchObject({
      ambiguous: false,
      messages: [],
    })
  })

  it.each([
    ['two roots', [null, null], true],
    ['missing parent', [null, 'absent'], true],
    ['self link', ['m1'], true],
    ['detached cycle', [null, 'm3', 'm2'], true],
    ['child before parent', ['m2', null], false],
  ] as const)('retains export order with %s', (_, parents, ambiguous) => {
    const raw = {
      ...chat,
      chat_messages: parents.map((parent, index) => ({
        ...message,
        uuid: `m${index + 1}`,
        parent_message_uuid: parent,
      })),
    }
    const result = claude.parse(raw)
    expect(result.ambiguous).toBe(ambiguous)
    expect(result.messages.map(({ parentId }) => parentId)).toEqual(parents)
    expect(result.warnings.length > 0).toBe(ambiguous)
  })

  it('checks long message chains without recursion over parent links', () => {
    const chat_messages = Array.from({ length: 12_000 }, (_, index) => ({
      ...message,
      uuid: String(index),
      parent_message_uuid: index ? String(index - 1) : null,
    }))
    expect(claude.parse({ ...chat, chat_messages }).ambiguous).toBe(false)
  })

  it('checks the 20 MiB limit in UTF-8 bytes before JSON parsing', () => {
    expect(claude.preview('[]'.padEnd(MAX_IMPORT))).toEqual([])
    expect(() => claude.preview('!'.repeat(MAX_IMPORT + 1))).toThrow(/20 MiB/)
    expect(() => claude.preview('😃'.repeat(MAX_IMPORT / 4 + 1))).toThrow(/20 MiB/)
  })

  it('rejects invalid arrays and ambiguous identity without printing private input', () => {
    expect(() => claude.preview('PRIVATE_SENTINEL')).toThrow(/Malformed JSON/)
    expect(() => claude.preview('PRIVATE_SENTINEL')).not.toThrow(/PRIVATE_SENTINEL/)
    expect(() => claude.preview(JSON.stringify(chat))).toThrow(/array/)
    expect(() => claude.preview(JSON.stringify([chat, null]))).toThrow(/conversation object/)
    expect(() => claude.preview(JSON.stringify([chat, chat]))).toThrow(/Duplicate conversation/)
    expect(() => claude.parse({ ...chat, chat_messages: [message, message] })).toThrow(
      /Duplicate message/,
    )
  })

  it('locates malformed records by position without disclosing the input value', () => {
    const broken = { ...message, uuid: 'm3', sender: 'PRIVATE_SENTINEL' }
    const invalid = JSON.stringify([
      first,
      {
        ...chat,
        chat_messages: [message, { ...message, uuid: 'm2' }, broken],
      },
    ])
    expect(() => claude.preview(invalid)).toThrow(/conversation 2.+message 3.+sender/)
    expect(() => claude.preview(invalid)).not.toThrow(/PRIVATE_SENTINEL/)
  })

  it.each([
    null,
    [],
    {},
    { ...chat, uuid: ' ' },
    { ...chat, name: 3 },
    { ...chat, updated_at: 42 },
    { ...chat, chat_messages: {} },
    { ...chat, chat_messages: [false] },
    { ...chat, extra: new Date() },
    { ...chat, extra: Number.POSITIVE_INFINITY },
  ])('rejects malformed conversation %#', (raw) => {
    expect(() => claude.parse(raw)).toThrow(/Invalid Claude export/)
  })

  it.each([
    { uuid: null },
    { uuid: '00000000-0000-0000-0000-000000000000' },
    { parent_message_uuid: 1 },
    { sender: 'unknown' },
    { created_at: false },
    { text: {} },
    { content: 'text' },
    { content: [{ type: 'text', text: 1 }] },
    { files: 'bad' },
    { files: [null] },
    { attachments: [{ file_name: 2 }] },
    { files: [{ file_name: 'name', sha256: 'bad' }] },
    { files: [{ file_name: 'name', extracted_content: [] }] },
  ])('rejects malformed message %#', (fields) => {
    expect(() => claude.parse({ ...chat, chat_messages: [{ ...message, ...fields }] })).toThrow(
      /Invalid Claude export/,
    )
  })

  it('rejects unknown data that would break or change during backup', () => {
    const nested = '['.repeat(512) + '0' + ']'.repeat(512)
    for (const extra of [nested, '1e999']) {
      expect(() => claude.preview(`[{"uuid":"c","chat_messages":[],"extra":${extra}}]`)).toThrow(
        /Invalid Claude export/,
      )
    }
  })
})

describe('explicit Claude selections', () => {
  it('adds only the requested chat and creates precisely indexed, missing originals', () => {
    const original = workspace()
    const selected = claude.preview(example).slice(0, 1)
    expect(mergeConversations(original, [])).toStrictEqual({
      workspace: original,
      added: 0,
      duplicates: 0,
      conflicts: 0,
    })
    const result = mergeConversations(original, selected)
    expect(result).toMatchObject({ added: 1, duplicates: 0, conflicts: 0 })
    expect(original).toStrictEqual(workspace())
    expect(result.workspace.conversations).toStrictEqual([first])
    expect(result.workspace.notes).toStrictEqual(original.notes)
    expect(JSON.stringify(result.workspace)).not.toContain('UNSELECTED_POSTER_604')
    const documents = result.workspace.documents
    expect(new Set(documents.map(({ id }) => id)).size).toBe(2)
    expect(documents).toStrictEqual(
      selected[0]!.messages[0]!.files.map((file, index) => ({
        ...file,
        id: expect.stringMatching(
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
        ),
        original: null,
        reference: { conversationId: 'synthetic-map', messageId: 'start', index },
      })),
    )
    selected[0]!.raw.name = 'An edit in preview'
    expect(result.workspace.conversations).toStrictEqual([first])
  })

  it('deduplicates reordered objects without overwriting a reconnected original', () => {
    const raw = {
      ...chat,
      chat_messages: [{ ...message, files: [{ file_name: 'key.txt' }] }],
      extra: { a: 1, b: [{ c: true, d: null }] },
    }
    const current = mergeConversations(workspace(), [claude.parse(raw)]).workspace
    current.documents[0]!.original = {
      base64: 'YWJj',
      size: 3,
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }
    const before = structuredClone(current)
    const reordered = {
      extra: { b: [{ d: null, c: true }], a: 1 },
      chat_messages: [{ files: [{ file_name: 'key.txt' }], ...message }],
      name: raw.name,
      uuid: raw.uuid,
    }
    const duplicate = mergeConversations(current, [claude.parse(reordered)])
    expect(duplicate).toStrictEqual({ workspace: before, added: 0, duplicates: 1, conflicts: 0 })
    const changed = mergeConversations(current, [
      claude.parse({ ...raw, extra: { a: 1, b: [{ c: false, d: null }] } }),
      claude.parse({ ...raw, chat_messages: [{ ...message, text: 'An edit' }] }),
    ])
    expect(changed).toStrictEqual({ workspace: before, added: 0, duplicates: 0, conflicts: 2 })
    expect(current).toStrictEqual(before)
  })

  it('counts duplicates, reordered arrays and different IDs with matching titles in one batch', () => {
    const sameTitle = { ...first, uuid: 'other' }
    const reverse = { ...first, chat_messages: [...first.chat_messages].reverse() }
    const result = mergeConversations(
      workspace(),
      [first, first, reverse, sameTitle].map(claude.parse),
    )
    expect(result).toMatchObject({ added: 2, duplicates: 1, conflicts: 1 })
    expect(result.workspace.conversations).toStrictEqual([first, sameTitle])
    expect(result.workspace.documents).toHaveLength(4)
  })

  it('keeps repeated file names distinct and resets indices per message', () => {
    const file = { file_name: 'same.txt' }
    const raw = {
      ...chat,
      uuid: '__proto__',
      chat_messages: [
        { ...message, files: [{}, file], attachments: [file] },
        { ...message, uuid: 'constructor', parent_message_uuid: 'm1', files: [file] },
      ],
    }
    const result = mergeConversations(workspace(), [claude.parse(raw)])
    expect(result.workspace.documents.map(({ reference }) => reference)).toStrictEqual([
      { conversationId: '__proto__', messageId: 'm1', index: 0 },
      { conversationId: '__proto__', messageId: 'm1', index: 1 },
      { conversationId: '__proto__', messageId: 'constructor', index: 0 },
    ])
  })

  it('bounds repeated source IDs before oversized references reach storage', () => {
    const raw = {
      ...chat,
      uuid: '界'.repeat(MiB / 32),
      chat_messages: [
        { ...message, files: Array.from({ length: 300 }, () => ({ file_name: 'x' })) },
      ],
    }
    const source = workspace()
    const preview = claude.preview(JSON.stringify([first, raw]))
    expect(() => mergeConversations(source, preview)).toThrow(/references.+25 MiB/)
    expect(source).toStrictEqual(workspace())
    expect(mergeConversations(source, preview.slice(0, 1)).added).toBe(1)
  })
})

it('rejects unsafe integer metadata before two different source records can collapse into one', () => {
  const raw = (integer: string) =>
    `[{"uuid":"id","chat_messages":[],"metadata":{"externalId":${integer}}}]`
  expect(() => claude.preview(raw('9007199254740993'))).toThrow(/integer.*string/i)
  expect(() => claude.parse(JSON.parse(raw('9007199254740992'))[0])).toThrow(/integer.*string/i)
  const exact = claude.preview(raw('"9007199254740993"'))
  expect(exact[0]?.raw.metadata).toEqual({ externalId: '9007199254740993' })
  expect(claude.preview(raw('9007199254740991'))[0]?.raw.metadata).toEqual({
    externalId: Number.MAX_SAFE_INTEGER,
  })
})
