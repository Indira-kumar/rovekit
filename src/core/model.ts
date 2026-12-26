// Only Snapshot and its descendants cross the backup boundary. Browser keys,
// parsed views, handoff selections and UI preferences stay outside it.
export const MiB = 1024 * 1024
export const MAX_IMPORT = 20 * MiB
export const MAX_DOCUMENT = 5 * MiB
export const MAX_SNAPSHOT = 25 * MiB

export type RawConversation = Record<string, unknown>

export interface Source {
  conversationId: string
  messageId: string
}

export interface Decision {
  id: string
  text: string
  source: Source | null
  supersededBy: string | null
}

export interface Original {
  base64: string
  size: number
  sha256: string
}

export interface FileReference {
  name: string
  extractedText: string
  expectedSha256: string | null
}

export interface DocumentRecord extends FileReference {
  id: string
  reference: (Source & { index: number }) | null
  original: Original | null
}

export interface Workspace {
  id: string
  title: string
  goal: string
  instructions: string
  state: string
  nextTask: string
  conversations: RawConversation[]
  decisions: Decision[]
  documents: DocumentRecord[]
  notes: { id: string; text: string }[]
  gaps: { id: string; text: string; documentId: string | null }[]
  dependencies: { id: string; name: string; instructions: string }[]
}

export interface Snapshot {
  version: 1
  snapshotAt: string
  workspace: Workspace
}

// A projection of the selected raw data. Never serialize it a second time.
export interface Message {
  id: string
  parentId: string | null
  sender: string
  timestamp: string | null
  text: string
  files: FileReference[]
}

export interface Conversation {
  id: string
  title: string
  timestamp: string | null
  messages: Message[]
  warnings: string[]
  ambiguous: boolean
  raw: RawConversation
}

export interface ConversationAdapter {
  parse: (input: unknown) => Conversation
  preview: (json: string) => Conversation[]
}
