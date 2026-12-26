import { describe, expect, it, vi } from 'vitest'
import fixture from '../fixtures/claude-variant.json'
import { claude } from '../src/core/claude'
import { MAX_IMPORT } from '../src/core/model'

const first = fixture[0]!
const example = JSON.stringify(fixture)
const message = { uuid: 'm1', sender: 'human', text: 'A synthetic message.' }
const chat = { uuid: 'c1', name: 'Synthetic', chat_messages: [message] }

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

  it.each([
    null,
    [],
    {},
    { ...chat, uuid: ' ' },
    { ...chat, name: 3 },
    { ...chat, updated_at: 'bad' },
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
