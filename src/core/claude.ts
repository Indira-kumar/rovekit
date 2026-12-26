import { MAX_IMPORT, MAX_SNAPSHOT, MiB } from './model'
import type { Conversation, ConversationAdapter, FileReference, Message, Workspace } from './model'

const ROOT = '00000000-0000-0000-0000-000000000000'
const utf8 = new TextEncoder()
const conversationFields = ['uuid', 'name', 'created_at', 'updated_at', 'chat_messages']
const messageFields = [
  'uuid',
  'parent_message_uuid',
  'sender',
  'created_at',
  'updated_at',
  'content',
  'text',
  'files',
  'attachments',
]
const fileFields = ['file_name', 'extracted_content', 'sha256']

// Only field names we supply and numeric positions belong in diagnostics.
class InvalidExport extends Error {}

function invalid(reason: string): never {
  throw new InvalidExport(
    `Invalid Claude export. ${reason} Choose an extracted conversations.json array.`,
  )
}

function readEntries<T>(entries: unknown[], kind: string, read: (entry: unknown) => T): T[] {
  return entries.map((entry, index) => {
    try {
      return read(entry)
    } catch (error) {
      if (error instanceof InvalidExport) {
        throw new InvalidExport(`Check ${kind} ${index + 1}. ${error.message}`)
      }
      throw error
    }
  })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Unknown fields also have to survive JSON serialization. In particular, JSON.parse
// can produce Infinity from a large exponent, or trees too deep to stringify.
function checkJson(value: unknown, depth = 0): void {
  if (depth > 128) invalid('A conversation is nested too deeply. Simplify the export.')
  if (Array.isArray(value)) {
    for (const item of value) checkJson(item, depth + 1)
  } else if (isObject(value)) {
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null)
      invalid('Expected plain JSON objects.')
    for (const key of Object.keys(value)) {
      const field = Object.getOwnPropertyDescriptor(value, key)
      if (!field || !('value' in field)) invalid('Expected plain JSON fields.')
      checkJson(field.value, depth + 1)
    }
  } else if (typeof value === 'number' && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    invalid('An integer exceeds the safe range. Encode large IDs and counts as JSON strings.')
  } else if (
    value !== null &&
    typeof value !== 'string' &&
    typeof value !== 'boolean' &&
    !Number.isFinite(value)
  ) {
    invalid('A conversation contains a value that cannot be saved as JSON.')
  }
}

function record(value: unknown, kind: string, fields: string[], warnings: Set<string>) {
  if (!isObject(value)) invalid(`Expected a ${kind} object.`)
  if (Object.keys(value).some((key) => !fields.includes(key))) {
    warnings.add(`Unsupported ${kind} fields are kept in private history.`)
  }
  return value
}

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) invalid(`Expected a non-empty ${field}.`)
  return value
}

function optionalText(value: unknown, field: string): string | null {
  if (value == null) return null
  if (typeof value !== 'string') invalid(`Expected text for ${field}.`)
  return value
}

// Optional source dates are display metadata. A runtime-specific date format in
// an existing v1 archive must never block recovery or change the raw record.
function timestamp(value: unknown, field: string, warnings: Set<string>): string | null {
  const text = optionalText(value, field)
  if (text === null) return null
  const day = text.slice(0, 10)
  const date = new Date(day + 'T00:00:00Z')
  if (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(date.valueOf()) &&
    date.toISOString().startsWith(day)
  ) {
    if (text === day) return day
    const time =
      /^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i
    if (time.test(text.slice(10))) {
      return text
        .toUpperCase()
        .replace(/\.(\d+)/, (_, digits: string) => '.' + digits.slice(0, 3).padEnd(3, '0'))
    }
  }
  warnings.add('Unrecognized timestamps are kept only in private history.')
  return null
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(`Expected an array for ${field}.`)
  return value
}

function readFiles(message: Record<string, unknown>, warnings: Set<string>): FileReference[] {
  const files: FileReference[] = []
  for (const field of ['files', 'attachments']) {
    for (const entry of list(message[field] ?? [], field)) {
      const file = record(entry, 'file', fileFields, warnings)
      const name = optionalText(file.file_name, 'file_name')
      if (!name?.trim()) {
        warnings.add('Unnamed file entries are kept only in private history.')
        continue
      }
      const digest = optionalText(file.sha256, 'sha256')
      if (digest !== null && !/^[a-f0-9]{64}$/i.test(digest)) {
        invalid('Expected a file sha256 of 64 hexadecimal characters.')
      }
      files.push({
        name,
        extractedText: optionalText(file.extracted_content, 'extracted_content') ?? '',
        expectedSha256: digest?.toLowerCase() ?? null,
      })
    }
  }
  return files
}

function readMessage(input: unknown, warnings: Set<string>): Message {
  const message = record(input, 'message', messageFields, warnings)
  const messageId = id(message.uuid, 'message uuid')
  if (messageId === ROOT) invalid('The root marker cannot be a message uuid.')
  const parent = message.parent_message_uuid
  const sender = message.sender
  if (sender !== 'human' && sender !== 'assistant') invalid('Expected a human or assistant sender.')
  const created = timestamp(message.created_at, 'created_at', warnings)
  const updated = timestamp(message.updated_at, 'updated_at', warnings)
  const legacy = optionalText(message.text, 'text')
  const blocks: string[] = []
  for (const value of list(message.content ?? [], 'content')) {
    const block = record(value, 'content block', ['type', 'text'], warnings)
    if (block.type !== 'text') {
      warnings.add('Unsupported content blocks are kept only in private history.')
      continue
    }
    if (typeof block.text !== 'string') invalid('Expected a string in a text block.')
    blocks.push(block.text)
  }
  return {
    id: messageId,
    parentId: parent == null || parent === ROOT ? null : id(parent, 'parent_message_uuid'),
    sender,
    timestamp: created ?? updated,
    text: blocks.length ? blocks.join('\n') : (legacy ?? ''),
    files: readFiles(message, warnings),
  }
}

// A unique child per parent and a walk from the root must cover every message.
// This also flags missing parents, disconnected cycles and multiple possible roots.
function isAmbiguous(messages: Message[]): boolean {
  const child = new Map<string | null, string>()
  for (const { id, parentId } of messages) {
    if (child.has(parentId)) return true
    child.set(parentId, id)
  }
  let seen = 0
  let current = child.get(null)
  while (current !== undefined) {
    seen++
    current = child.get(current)
  }
  return seen !== messages.length
}

function parse(input: unknown): Conversation {
  checkJson(input)
  const warnings = new Set<string>()
  const raw = record(input, 'conversation', conversationFields, warnings)
  const conversationId = id(raw.uuid, 'conversation uuid')
  const name = optionalText(raw.name, 'name')
  const created = timestamp(raw.created_at, 'created_at', warnings)
  const updated = timestamp(raw.updated_at, 'updated_at', warnings)
  const seen = new Set<string>()
  const messages = readEntries(list(raw.chat_messages, 'chat_messages'), 'message', (entry) => {
    const message = readMessage(entry, warnings)
    if (seen.has(message.id)) invalid('Duplicate message uuid in a conversation.')
    seen.add(message.id)
    return message
  })
  const ambiguous = isAmbiguous(messages)
  if (ambiguous) warnings.add('Review branches or incomplete parent links. No path was selected.')
  return {
    id: conversationId,
    title: name?.trim() ? name : 'Untitled conversation',
    timestamp: updated ?? created,
    messages,
    warnings: [...warnings],
    ambiguous,
    raw,
  }
}

function preview(json: string): Conversation[] {
  if (json.length > MAX_IMPORT || utf8.encode(json).byteLength > MAX_IMPORT) {
    invalid(
      `The input exceeds ${MAX_IMPORT / MiB} MiB. Split it into smaller arrays of whole conversations.`,
    )
  }
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    // Native JSON errors can contain snippets of private history.
    invalid('Malformed JSON. Check the file and extract any ZIP first.')
  }
  const seen = new Set<string>()
  return readEntries(list(data, 'conversations.json'), 'conversation', (entry) => {
    const conversation = parse(entry)
    if (seen.has(conversation.id))
      invalid('Duplicate conversation uuid. Preview each version separately.')
    seen.add(conversation.id)
    return conversation
  })
}

export const claude: ConversationAdapter = { parse, preview }

// Compare the entire JSON record, including unsupported fields. Arrays are ordered,
// object properties are not. Both trees have already passed checkJson.
function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left)) {
    return (
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameJson(item, right[index]))
    )
  }
  if (!isObject(left) || !isObject(right)) return false
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
  )
}

// Preview only compares candidates with this workspace. The merge repeats the
// comparison against its growing set so direct callers also handle batch repeats.
export function existingImports(workspace: Workspace, candidates: Conversation[]) {
  const byId = new Map(workspace.conversations.map((raw) => [raw.uuid, raw]))
  const skipped = new Map<string, 'duplicate' | 'conflict'>()
  for (const { id, raw } of candidates) {
    const prior = byId.get(id)
    if (prior) skipped.set(id, sameJson(prior, raw) ? 'duplicate' : 'conflict')
  }
  return skipped
}

export function mergeConversations(
  workspace: Workspace,
  selected: Conversation[],
): { workspace: Workspace; added: number; duplicates: number; conflicts: number } {
  const byId = new Map(workspace.conversations.map((raw) => [raw.uuid, raw]))
  const conversations = [...workspace.conversations]
  const documents = [...workspace.documents]
  let newDocumentBytes = 0
  let duplicates = 0
  let conflicts = 0
  for (const { raw } of selected) {
    // Derive both identity and file links from the raw record that will be saved.
    const conversation = parse(raw)
    const prior = byId.get(conversation.id)
    if (prior) {
      if (sameJson(prior, raw)) duplicates++
      else conflicts++
      continue
    }
    const saved = structuredClone(raw)
    conversations.push(saved)
    byId.set(conversation.id, saved)
    for (const message of conversation.messages) {
      message.files.forEach((file, index) => {
        const document = {
          ...file,
          id: crypto.randomUUID(),
          reference: { conversationId: conversation.id, messageId: message.id, index },
          original: null,
        }
        // Long source IDs repeat in every reference. Bound that expansion before
        // the storage layer serializes and checks the complete snapshot.
        newDocumentBytes += utf8.encode(JSON.stringify(document)).byteLength
        if (newDocumentBytes > MAX_SNAPSHOT) {
          throw new Error(
            `File references alone exceed the ${MAX_SNAPSHOT / MiB} MiB backup limit. Select fewer conversations or reduce the export.`,
          )
        }
        documents.push(document)
      })
    }
  }
  const added = conversations.length - workspace.conversations.length
  return {
    workspace: added ? { ...workspace, conversations, documents } : workspace,
    added,
    duplicates,
    conflicts,
  }
}
