import { decodeOriginal, sha256 } from './bytes'
import {
  MAX_DOCUMENT,
  MAX_SNAPSHOT,
  type Conversation,
  type ConversationAdapter,
  type FileReference,
  type Snapshot,
  type Source,
  type Workspace,
} from './model'

function withinLimit(json: string): void {
  if (json.length > MAX_SNAPSHOT || new TextEncoder().encode(json).byteLength > MAX_SNAPSHOT) {
    throw new Error('Backup exceeds 25 MiB. Choose a smaller backup or reduce the workspace size.')
  }
}

function invalid(path: string, detail: string): never {
  throw new Error(`Invalid backup at ${path}. ${detail} Choose an intact version 1 backup.`)
}

type Fields = Record<string, unknown>

function record(input: unknown, path: string, keys?: string[]): Fields {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    invalid(path, 'Expected an object.')
  }
  if (keys) {
    for (const key of keys) {
      if (!Object.hasOwn(input, key)) invalid(`${path}.${key}`, 'Required field is missing.')
    }
    if (Object.keys(input).length !== keys.length) invalid(path, 'Unexpected field.')
  }
  return input as Fields
}

function list(input: unknown, path: string): unknown[] {
  if (!Array.isArray(input)) invalid(path, 'Expected an array.')
  return input
}

function text(input: unknown, path: string, nonblank = false): asserts input is string {
  if (typeof input !== 'string') invalid(path, 'Expected a string.')
  if (nonblank && !input.trim()) invalid(path, 'Expected a nonblank string.')
}

function digest(input: unknown, path: string): void {
  if (typeof input !== 'string' || !/^[a-f0-9]{64}$/.test(input)) {
    invalid(path, 'Expected a lowercase SHA-256 digest.')
  }
}

function source(input: unknown, path: string, indexed = false): void {
  const fields = indexed
    ? ['conversationId', 'messageId', 'index']
    : ['conversationId', 'messageId']
  const value = record(input, path, fields)
  text(value.conversationId, `${path}.conversationId`, true)
  text(value.messageId, `${path}.messageId`, true)
  if (
    indexed &&
    (typeof value.index !== 'number' || !Number.isSafeInteger(value.index) || value.index < 0)
  ) {
    invalid(`${path}.index`, 'Expected a zero-based file index.')
  }
}

function records(
  input: unknown,
  name: string,
  fields: string[],
  check: (entry: Fields, path: string) => void,
): void {
  const ids = new Set<string>()
  for (const [i, item] of list(input, name).entries()) {
    const path = `${name}[${i}]`
    const entry = record(item, path, ['id', ...fields])
    text(entry.id, `${path}.id`, true)
    if (ids.has(entry.id)) invalid(`${path}.id`, 'Duplicate record ID.')
    ids.add(entry.id)
    check(entry, path)
  }
}

// Keep this boundary explicit. Only raw conversations can contain additional fields.
function validateShape(input: unknown): asserts input is Snapshot {
  const root = record(input, 'snapshot')
  if (root.version !== 1) {
    throw new Error('Unsupported backup version. Choose a RoveKit version 1 JSON backup.')
  }
  record(root, 'snapshot', ['version', 'snapshotAt', 'workspace'])
  const at = root.snapshotAt
  if (
    typeof at !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(at) ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString().slice(0, 10) !== at.slice(0, 10)
  ) {
    invalid('snapshotAt', 'Expected a valid UTC timestamp such as 2026-06-05T17:00:00.000Z.')
  }
  const prose = ['goal', 'instructions', 'state', 'nextTask']
  const w = record(root.workspace, 'workspace', [
    'id',
    'title',
    ...prose,
    'conversations',
    'decisions',
    'documents',
    'notes',
    'gaps',
    'dependencies',
  ])
  text(w.id, 'workspace.id', true)
  text(w.title, 'workspace.title', true)
  for (const key of prose) text(w[key], `workspace.${key}`)
  for (const [i, raw] of list(w.conversations, 'conversations').entries()) {
    record(raw, `conversations[${i}]`)
  }
  records(w.decisions, 'decisions', ['text', 'source', 'supersededBy'], (entry, path) => {
    text(entry.text, `${path}.text`, true)
    if (entry.source !== null) source(entry.source, `${path}.source`)
    if (entry.supersededBy !== null) text(entry.supersededBy, `${path}.supersededBy`, true)
  })
  records(w.notes, 'notes', ['text'], (entry, path) => text(entry.text, `${path}.text`, true))
  records(w.gaps, 'gaps', ['text', 'documentId'], (entry, path) => {
    text(entry.text, `${path}.text`, true)
    if (entry.documentId !== null) text(entry.documentId, `${path}.documentId`, true)
  })
  records(w.dependencies, 'dependencies', ['name', 'instructions'], (entry, path) => {
    text(entry.name, `${path}.name`, true)
    text(entry.instructions, `${path}.instructions`)
  })
  records(
    w.documents,
    'documents',
    ['name', 'extractedText', 'expectedSha256', 'reference', 'original'],
    (entry, path) => {
      text(entry.name, `${path}.name`, true)
      text(entry.extractedText, `${path}.extractedText`)
      if (entry.expectedSha256 !== null) digest(entry.expectedSha256, `${path}.expectedSha256`)
      if (entry.reference !== null) {
        source(entry.reference, `${path}.reference`, true)
      } else if (
        entry.original === null ||
        entry.expectedSha256 !== null ||
        entry.extractedText !== ''
      ) {
        invalid(
          path,
          'A standalone attachment needs original bytes, no expected digest and empty extracted text.',
        )
      }
      if (entry.original !== null) {
        const original = record(entry.original, `${path}.original`, ['base64', 'size', 'sha256'])
        text(original.base64, `${path}.original.base64`)
        const size = original.size
        if (
          typeof size !== 'number' ||
          !Number.isInteger(size) ||
          size < 0 ||
          size > MAX_DOCUMENT
        ) {
          invalid(`${path}.original.size`, 'Expected a byte count between 0 and 5 MiB.')
        }
        digest(original.sha256, `${path}.original.sha256`)
      }
    },
  )
}

function checkDecisions(workspace: Workspace): void {
  const decisions = new Map(workspace.decisions.map((entry) => [entry.id, entry]))
  // Iterative traversal allows long histories. Each chain is checked at most once.
  const complete = new Set<string>()
  for (const [i, entry] of workspace.decisions.entries()) {
    if (complete.has(entry.id)) continue
    const path = `decisions[${i}].supersededBy`
    const chain = new Set<string>()
    let id: string | null = entry.id
    while (id !== null && !complete.has(id)) {
      if (chain.has(id)) invalid(path, 'Decision supersession cycle.')
      chain.add(id)
      const current = decisions.get(id)
      if (!current) invalid(path, 'Supersession points to an unknown decision.')
      id = current.supersededBy
    }
    for (const visited of chain) complete.add(visited)
  }
}

function checkReferences(workspace: Workspace, parse: ConversationAdapter['parse']): void {
  type Files = Map<number, FileReference>
  const conversations = new Map<string, Map<string, Files>>()
  let remaining = 0
  for (const [i, raw] of workspace.conversations.entries()) {
    const path = `conversations[${i}]`
    let conversation: Conversation
    try {
      conversation = parse(raw)
    } catch {
      // Adapter errors might include private source text.
      invalid(
        path,
        'Check conversation and message IDs, text blocks and file fields. Large integers must be JSON strings.',
      )
    }
    text(conversation.id, `${path}.id`, true)
    if (conversations.has(conversation.id)) invalid(path, 'Duplicate conversation ID.')
    const messages = new Map<string, Files>()
    for (const message of conversation.messages) {
      text(message.id, `${path}.messageId`, true)
      if (messages.has(message.id)) invalid(path, 'Duplicate message ID.')
      messages.set(message.id, new Map(message.files.entries()))
      remaining += message.files.length
    }
    conversations.set(conversation.id, messages)
  }

  function filesAt(link: Source, path: string): Files {
    const files = conversations.get(link.conversationId)?.get(link.messageId)
    if (!files) invalid(path, 'Source conversation or message is missing.')
    return files
  }
  for (const [i, decision] of workspace.decisions.entries()) {
    if (decision.source) filesAt(decision.source, `decisions[${i}].source`)
  }
  for (const [i, doc] of workspace.documents.entries()) {
    if (!doc.reference) continue
    const path = `documents[${i}].reference`
    const files = filesAt(doc.reference, path)
    const file = files.get(doc.reference.index)
    if (!file) invalid(path, 'File index is missing or already linked.')
    if (
      file.name !== doc.name ||
      file.extractedText !== doc.extractedText ||
      file.expectedSha256 !== doc.expectedSha256
    ) {
      invalid(path, 'Document name, extracted text or expected SHA-256 differs from its source.')
    }
    files.delete(doc.reference.index)
    remaining--
  }
  if (remaining) invalid('documents', 'A source file has no document record.')
  const documents = new Set(workspace.documents.map((doc) => doc.id))
  for (const [i, gap] of workspace.gaps.entries()) {
    if (gap.documentId !== null && !documents.has(gap.documentId)) {
      invalid(`gaps[${i}].documentId`, 'Gap points to an unknown document.')
    }
  }
}

export function serializeSnapshot(
  workspace: Workspace,
  // Use the shortest supported precision. A full v1 file with whole seconds
  // must not gain four bytes when we save or download a fresh copy.
  snapshotAt = new Date().toISOString().slice(0, 19) + 'Z',
): string {
  const snapshot: Snapshot = { version: 1, snapshotAt, workspace }
  validateShape(snapshot)
  let json: string
  try {
    json = JSON.stringify(snapshot)
  } catch {
    throw new Error('Cannot serialize this backup. Check for unsupported or deeply nested data.')
  }
  withinLimit(json)
  return json
}

export async function parseSnapshot(
  json: string,
  parse: ConversationAdapter['parse'],
): Promise<Snapshot> {
  withinLimit(json)
  let input: unknown
  try {
    input = JSON.parse(json)
  } catch {
    throw new Error('Invalid JSON. Choose an intact RoveKit version 1 backup.')
  }
  validateShape(input)
  checkDecisions(input.workspace)
  checkReferences(input.workspace, parse)
  // Check one original at a time to bound the amount of decoded data in memory.
  for (const [i, { original }] of input.workspace.documents.entries()) {
    if (!original) continue
    const path = `documents[${i}].original`
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = decodeOriginal(original)
    } catch (error) {
      invalid(path, error instanceof Error ? error.message : 'Invalid document bytes.')
    }
    if ((await sha256(bytes)) !== original.sha256) invalid(path, 'SHA-256 digest mismatch.')
  }
  // An external writer can encode numbers more compactly than JSON.stringify.
  // Verify re-exportability before the UI offers to restore the snapshot.
  serializeSnapshot(input.workspace)
  return input
}
