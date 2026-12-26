import type { Conversation, DocumentRecord, Workspace } from './model'
import { needsOriginal } from './workspace'

// Text areas use LF and UTF-8 downloads replace isolated UTF-16 surrogates.
// Normalize only the handoff view so both selection and output agree with it.
export function handoffText(text: string): string {
  return text.replace(/\r\n?/g, '\n').toWellFormed()
}

export interface ReportRow {
  key: string
  kind:
    | 'goal'
    | 'instructions'
    | 'state'
    | 'nextTask'
    | 'decision'
    | 'conversation'
    | 'document'
    | 'note'
    | 'gap'
    | 'dependency'
    | 'memory'
  id: string
  label: string
  detail: string
  backup: string
  handoff: string
  reason: string
  action: string
  selectable: boolean
  included: boolean
}

type Item = Omit<ReportRow, 'key' | 'selectable' | 'included' | 'handoff'> & {
  handoff?: string
  share?: 'whole' | string[]
}

export function fileStatus(file: DocumentRecord) {
  if (!file.original) {
    return {
      backup: 'Reference only',
      reason: 'The reference is saved, but the original bytes are missing.',
    }
  }
  if (!file.reference) {
    return { backup: 'Original retained', reason: 'The attached file is saved in the backup.' }
  }
  if (file.expectedSha256 && file.expectedSha256 === file.original.sha256) {
    return {
      backup: 'Digest match',
      reason: 'The supplied file matches the recorded SHA-256 digest.',
    }
  }
  return {
    backup: 'User supplied',
    reason: file.expectedSha256
      ? 'The supplied file differs from the recorded digest.'
      : 'There is no prior digest to confirm that the supplied file matches the original.',
  }
}

export function buildReport(
  workspace: Workspace,
  conversations: Conversation[],
  selection: ReadonlyMap<string, string>,
): ReportRow[] {
  const rows: ReportRow[] = []

  // Validate against the current records every time. Never put source messages or
  // extracted text in the row just to make excerpt selection possible.
  function add({ share, handoff = 'Excluded', ...item }: Item) {
    const key = `${item.kind}:${item.id}`
    const value = selection.get(key)
    const selectable = share === 'whole' || !!share?.some((text) => text.trim())
    const included =
      share === 'whole'
        ? value === ''
        : !!share &&
          typeof value === 'string' &&
          value.length <= 1200 &&
          !!value.trim() &&
          share.some((text) => handoffText(text).includes(handoffText(value)))
    if (included) handoff = share === 'whole' ? 'Included' : 'Excerpt included'
    else if (selectable && value !== undefined && Array.isArray(share)) {
      item.reason += ' Select up to 1,200 characters exactly as they appear in the source.'
    }
    rows.push({ ...item, key, selectable, included, handoff })
  }

  const project = [workspace.title, workspace.goal].filter((text) => text.trim()).join('\n')
  const fields = [
    ['goal', 'Project & goal', project],
    ['instructions', 'Instructions', workspace.instructions],
    ['state', 'Current state', workspace.state],
    ['nextTask', 'Next task', workspace.nextTask],
  ] as const
  for (const [kind, label, detail] of fields) {
    if (!detail.trim()) continue
    add({
      kind,
      id: workspace.id,
      label,
      detail,
      backup: 'Preserved',
      reason:
        kind === 'goal'
          ? 'Selection shares the title and goal together.'
          : 'Shared only when selected.',
      action: 'Edit',
      share: 'whole',
    })
  }

  for (const decision of workspace.decisions) {
    const current = decision.supersededBy === null
    add({
      kind: 'decision',
      id: decision.id,
      label: current ? 'Current decision' : 'Superseded decision',
      detail: decision.text,
      backup: 'Preserved',
      reason: current
        ? 'Only the decision text can be shared.'
        : 'A later decision replaced this one.',
      action: current ? (decision.source ? 'View source' : 'Edit') : 'Inspect history',
      share: current && decision.text.trim() ? 'whole' : undefined,
    })
  }

  const stored = new Set(workspace.conversations.map((raw) => raw.uuid))
  for (const conversation of conversations) {
    if (!stored.has(conversation.id)) continue
    const count = conversation.messages.length
    const texts = conversation.messages.map((message) => message.text)
    add({
      kind: 'conversation',
      id: conversation.id,
      label: conversation.title,
      detail: `${count} ${count === 1 ? 'message' : 'messages'}`,
      backup: 'Preserved',
      reason: 'History stays private. Only an excerpt from one message can be shared.',
      action: texts.some((text) => text.trim()) ? 'Select a specific excerpt' : 'Inspect history',
      share: texts,
    })
  }

  const documents = new Map(workspace.documents.map((file) => [file.id, file]))
  for (const file of workspace.documents) {
    const hasText = !!file.extractedText.trim()
    add({
      kind: 'document',
      id: file.id,
      label: file.name,
      detail: hasText ? 'Extracted text available' : 'No extracted text',
      ...fileStatus(file),
      handoff: needsOriginal(file) ? 'Original missing' : 'Excluded',
      action: !file.original
        ? 'Locate original'
        : hasText
          ? 'Review a text excerpt'
          : 'Review file',
      share: [file.extractedText],
    })
  }

  for (const gap of workspace.gaps) {
    const linked = gap.documentId === null ? undefined : documents.get(gap.documentId)
    const resolved = linked && !needsOriginal(linked)
    add({
      kind: 'gap',
      id: gap.id,
      label: resolved ? 'Resolved gap' : 'Known gap',
      detail: resolved ? 'The linked file is available.' : gap.text,
      backup: 'Preserved',
      reason: resolved ? 'This gap no longer applies.' : 'The gap is shared only when selected.',
      action: resolved ? 'Review file' : 'Edit',
      share: !resolved && gap.text.trim() ? 'whole' : undefined,
    })
  }

  for (const note of workspace.notes) {
    add({
      kind: 'note',
      id: note.id,
      label: 'Private note',
      detail: 'Private backup only',
      backup: 'Preserved',
      reason: 'Private notes cannot be included in a brief.',
      action: 'Review privately',
    })
  }

  for (const dependency of workspace.dependencies) {
    add({
      kind: 'dependency',
      id: dependency.id,
      label: dependency.name,
      detail: dependency.instructions || 'No setup instructions recorded.',
      backup: 'Description only',
      handoff: 'Manual setup',
      reason: 'The connection must be set up separately at the destination.',
      action: 'Record setup instructions',
    })
  }

  add({
    kind: 'memory',
    id: workspace.id,
    label: 'Provider-native memory',
    detail: 'Outside the workspace',
    backup: 'Unknown',
    handoff: 'Unverified',
    reason: 'The workspace cannot verify what a provider remembers.',
    action: 'Review manually',
  })
  return rows
}
