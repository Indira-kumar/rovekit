import { expect, test } from 'vitest'
import type { Conversation, Workspace } from '../src/core/model'
import { renderMarkdown } from '../src/core/markdown'

const message = {
  id: 'message-246',
  parentId: null,
  sender: 'sender-429',
  timestamp: null,
  text: 'HISTORY_864. Adjacent bookings are valid.',
  files: [],
}
const chat: Conversation = {
  id: 'chat-187',
  title: 'Do not share the chat title',
  timestamp: null,
  messages: [message, { ...message, id: 'message-247', text: 'Check overlap.' }],
  warnings: ['WARNING_821'],
  ambiguous: true,
  raw: { uuid: 'chat-187', account: 'ACCOUNT_583', extra: 'RAW_792' },
}
const source = { conversationId: chat.id, messageId: message.id }
const file = {
  id: 'file-371',
  name: 'plots.csv',
  reference: { ...source, index: 0 },
  expectedSha256: null,
  extractedText: 'EXTRACT_676. Plot A is available. Internal details.',
  original: null,
}
const original = {
  base64: 'YWJj',
  size: 3,
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
}
const workspace: Workspace = {
  id: 'project',
  title: 'Orchard',
  goal: 'Build an offline booking app for a community garden.',
  instructions: 'Treat reservations as half-open intervals. Adjacent bookings are valid.',
  state: 'Schedule view ready.',
  nextTask: 'Write a failing test for overlapping reservations on the same plot.',
  conversations: [chat.raw],
  decisions: [
    { id: 'old', text: 'Use PostgreSQL.', source, supersededBy: 'current' },
    { id: 'current', text: 'Use SQLite for offline bookings.', source, supersededBy: null },
  ],
  documents: [file],
  gaps: [
    {
      id: 'plots',
      text: 'Use synthetic plot IDs until the inventory arrives.',
      documentId: file.id,
    },
  ],
  notes: [{ id: 'private', text: 'PRIVATE_482' }],
  dependencies: [{ id: 'calendar', name: 'Calendar', instructions: 'SETUP_122' }],
}

test('the Orchard brief contains only the approved fields in reading order', () => {
  const selection = new Map([
    ['gap:plots', ''],
    ['nextTask:project', ''],
    ['decision:current', ''],
    ['instructions:project', ''],
    ['goal:project', ''],
  ])
  const brief = renderMarkdown(workspace, [chat], selection)
  expect(brief).toBe(
    [
      '**Orchard**  \nBuild an offline booking app for a community garden.',
      '**Decision** — Use SQLite for offline bookings.',
      '**Rule** — Treat reservations as half-open intervals. Adjacent bookings are valid.',
      '**Next task** — Write a failing test for overlapping reservations on the same plot.',
      '**Known gap** — Use synthetic plot IDs until the inventory arrives.',
    ].join('\n\n'),
  )
  expect(brief).not.toMatch(/OTHER_WORKSPACE_917|PRIVATE_482|PostgreSQL/)
})

test('empty, forged and stale approvals produce no text, including no project title', () => {
  expect(renderMarkdown(workspace, [chat], new Map())).toBe('')
  const other = {
    ...chat,
    id: 'other',
    raw: { uuid: 'other' },
    messages: [{ ...message, text: 'OTHER_WORKSPACE_917' }],
  }
  const selection = new Map([
    ['goal:other', ''],
    ['state:project', 'Schedule view ready.'],
    ['instructions:project', ' '],
    ['decision:old', ''],
    ['decision:removed', ''],
    ['conversation:chat-187', ''],
    ['conversation:other', 'OTHER_WORKSPACE_917'],
    ['document:file-371', ''],
    ['note:private', ''],
    ['dependency:calendar', ''],
    ['memory:project', ''],
    ['account:chat-187', 'ACCOUNT_583'],
    ['extra:project', ''],
    ['__proto__', ''],
  ])
  const withUnknownField = { ...workspace, extra: 'UNKNOWN_462' }
  expect(renderMarkdown(withUnknownField, [chat, other], selection)).toBe('')
  selection.set('decision:current', '')
  expect(renderMarkdown(withUnknownField, [chat, other], selection)).toBe(
    '**Decision** — Use SQLite for offline bookings.',
  )
})

test('the title can stand alone and other selected fields do not implicitly add it', () => {
  const titleOnly = { ...workspace, goal: '  ' }
  expect(renderMarkdown(titleOnly, [chat], new Map([['goal:project', '']]))).toBe('**Orchard**')
  expect(renderMarkdown(workspace, [chat], new Map([['state:project', '']]))).toBe(
    '**Current state** — Schedule view ready.',
  )
  const manualGap = {
    ...workspace,
    gaps: [{ id: 'gap', documentId: null, text: 'Ask for availability.' }],
  }
  expect(renderMarkdown(manualGap, [chat], new Map([['gap:gap', '']]))).toBe(
    '**Known gap** — Ask for availability.',
  )
})

test('excerpts contribute no surrounding text, account data, titles, filenames or file bytes', () => {
  const withFile = { ...workspace, documents: [{ ...file, original }] }
  const selection = new Map([
    ['conversation:chat-187', 'Adjacent bookings'],
    ['document:file-371', 'Plot A is available.'],
  ])
  const brief = renderMarkdown(withFile, [chat], selection)
  expect(brief).toBe(
    '**Conversation excerpt** — Adjacent bookings\n\n**Document excerpt** — Plot A is available.',
  )
  expect(brief).not.toMatch(
    /PRIVATE_482|HISTORY_864|EXTRACT_676|RAW_792|ACCOUNT_583|WARNING_821|YWJj/,
  )
  expect(brief).not.toContain(original.sha256)
})

test('manual excerpts must occur verbatim within one current message or the chosen extracted text', () => {
  for (const value of [
    ' ',
    'adjacent bookings',
    'Adjacent bookings  ',
    'valid.\nCheck overlap.',
    'valid.Check overlap.',
    'RAW_792',
    'Plot A is available.',
    chat.title,
    message.sender,
  ]) {
    expect(renderMarkdown(workspace, [chat], new Map([['conversation:chat-187', value]]))).toBe('')
  }
  const withFile = { ...workspace, documents: [{ ...file, original }] }
  for (const value of [
    ' ',
    'Adjacent bookings',
    file.name,
    original.base64,
    original.sha256,
    'abc',
  ]) {
    expect(renderMarkdown(withFile, [chat], new Map([['document:file-371', value]]))).toBe('')
  }
})

test('the 1,200 character excerpt limit applies even when a longer selection exists in both sources', () => {
  const text = 'x'.repeat(1201)
  const longChat = { ...chat, messages: [{ ...message, text }] }
  const longFile = { ...workspace, documents: [{ ...file, extractedText: text }] }
  for (const key of ['document:file-371', 'conversation:chat-187']) {
    const exact = text.slice(0, 1200)
    expect(renderMarkdown(longFile, [longChat], new Map([[key, exact]]))).toContain(exact)
    expect(renderMarkdown(longFile, [longChat], new Map([[key, text]]))).toBe('')
  }
})

test('previously valid selections expire on supersession, reconnection or changes to source text', () => {
  const selection = new Map([
    ['decision:current', ''],
    ['gap:plots', ''],
    ['conversation:chat-187', 'Adjacent bookings'],
    ['document:file-371', 'Plot A is available.'],
  ])
  expect(renderMarkdown(workspace, [chat], selection).split('\n\n')).toHaveLength(4)
  const changed = {
    ...workspace,
    decisions: [
      ...workspace.decisions.map((decision) => ({ ...decision, supersededBy: 'replacement' })),
      { id: 'replacement', text: 'New decision.', source, supersededBy: null },
    ],
    documents: [{ ...file, extractedText: 'Revised inventory', original }],
  }
  const editedChat = { ...chat, messages: [{ ...message, text: 'Revised rules' }] }
  expect(renderMarkdown(changed, [editedChat], selection)).toBe('')
})

test('HTML and image links in approved text remain literal Markdown text', () => {
  const text = '<img src="https://example.invalid/pixel"> ![pixel](https://example.invalid/pixel)'
  const markup = { ...chat, messages: [{ ...message, text }] }
  const brief = renderMarkdown(workspace, [markup], new Map([['conversation:chat-187', text]]))
  expect(brief).toBe(
    '**Conversation excerpt** — &lt;img src="https://example.invalid/pixel"&gt; !\\[pixel\\](https://example.invalid/pixel)',
  )
})

test('copy, textarea and UTF-8 file share line endings and well-formed Unicode without changing the archive', () => {
  const instructions = 'Start\r\nNext\rEnd 🪴\uD800'
  const original = { ...workspace, instructions }
  const brief = renderMarkdown(original, [chat], new Map([['instructions:project', '']]))
  expect(brief).toBe('**Rule** — Start\nNext\nEnd 🪴\uFFFD')
  expect(original.instructions).toBe(instructions)
  expect(new TextDecoder().decode(new TextEncoder().encode(brief))).toBe(brief)
})

test('multiline excerpts selected in a text area match CRLF and CR source records', () => {
  const windowsChat = {
    ...chat,
    messages: [{ ...message, text: 'Hidden. Line 1\r\nLine 2. Private.' }],
  }
  const withText = { ...workspace, documents: [{ ...file, extractedText: 'Column 1\rColumn 2' }] }
  const selected = new Map([
    ['conversation:chat-187', 'Line 1\nLine 2'],
    ['document:file-371', 'Column 1\nColumn 2'],
  ])
  expect(renderMarkdown(withText, [windowsChat], selected)).toBe(
    '**Conversation excerpt** — Line 1\nLine 2\n\n**Document excerpt** — Column 1\nColumn 2',
  )
})
