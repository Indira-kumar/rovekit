import type { Decision, DocumentRecord, FileReference, Original, Source, Workspace } from './model'

export type ProjectContext = Pick<
  Workspace,
  'title' | 'goal' | 'instructions' | 'state' | 'nextTask'
>

function required(text: string, label: string) {
  if (!text.trim()) throw new Error(`Enter ${label}.`)
  return text
}

export function createWorkspace(title: string): Workspace {
  return {
    id: crypto.randomUUID(),
    title: required(title, 'a workspace name').trim(),
    goal: '',
    instructions: '',
    state: '',
    nextTask: '',
    conversations: [],
    decisions: [],
    documents: [],
    notes: [],
    gaps: [],
    dependencies: [],
  }
}

export function updateContext(workspace: Workspace, fields: Partial<ProjectContext>): Workspace {
  return {
    ...workspace,
    title:
      fields.title === undefined
        ? workspace.title
        : required(fields.title, 'a workspace name').trim(),
    goal: fields.goal?.trim() ?? workspace.goal,
    instructions: fields.instructions?.trim() ?? workspace.instructions,
    state: fields.state?.trim() ?? workspace.state,
    nextTask: fields.nextTask?.trim() ?? workspace.nextTask,
  }
}

export function addDecision(
  workspace: Workspace,
  text: string,
  source: Source | null,
  replaces?: string,
): Workspace {
  const decision: Decision = {
    id: crypto.randomUUID(),
    text: required(text, 'a decision'),
    source,
    supersededBy: null,
  }
  const next = { ...workspace, decisions: [...workspace.decisions, decision] }
  return replaces ? supersede(next, replaces, decision.id) : next
}

export function editDecision(workspace: Workspace, id: string, text: string): Workspace {
  const value = required(text, 'a decision')
  return {
    ...workspace,
    decisions: workspace.decisions.map((d) => (d.id === id ? { ...d, text: value } : d)),
  }
}

export function supersede(workspace: Workspace, prior: string, current: string): Workspace {
  const active = (id: string) => workspace.decisions.some((d) => d.id === id && !d.supersededBy)
  if (prior === current || !active(prior) || !active(current)) {
    throw new Error('Choose two different active decisions.')
  }
  return {
    ...workspace,
    decisions: workspace.decisions.map((d) =>
      d.id === prior ? { ...d, supersededBy: current } : d,
    ),
  }
}

export function attach(workspace: Workspace, name: string, original: Original): Workspace {
  const file: FileReference = {
    name: required(name, 'a file name'),
    expectedSha256: null,
    extractedText: '',
  }
  return {
    ...workspace,
    documents: [
      ...workspace.documents,
      { ...file, id: crypto.randomUUID(), reference: null, original },
    ],
  }
}

export function reconnect(workspace: Workspace, id: string, original: Original): Workspace {
  const existing = workspace.documents.find((d) => d.id === id)
  if (!existing || !existing.reference) throw new Error('Choose a file reference to reconnect.')
  return {
    ...workspace,
    documents: workspace.documents.map((d) => (d.id === id ? { ...d, original } : d)),
  }
}

export function saveNote(workspace: Workspace, text: string, id?: string): Workspace {
  const note = { id: id ?? crypto.randomUUID(), text: required(text, 'a private note') }
  return {
    ...workspace,
    notes: id ? workspace.notes.map((n) => (n.id === id ? note : n)) : [...workspace.notes, note],
  }
}

// A replacement can be available for download while the original is still missing.
export function needsOriginal(doc: DocumentRecord): boolean {
  return (
    !doc.original || (doc.expectedSha256 !== null && doc.original.sha256 !== doc.expectedSha256)
  )
}

export function saveGap(
  workspace: Workspace,
  text: string,
  documentId: string | null,
  id?: string,
): Workspace {
  if (documentId && !workspace.documents.some((d) => d.id === documentId && needsOriginal(d))) {
    throw new Error('Choose a missing document.')
  }
  const gap = {
    id: id ?? crypto.randomUUID(),
    text: required(text, 'a gap description'),
    documentId,
  }
  return {
    ...workspace,
    gaps: id ? workspace.gaps.map((g) => (g.id === id ? gap : g)) : [...workspace.gaps, gap],
  }
}

export function saveDependency(
  workspace: Workspace,
  name: string,
  instructions: string,
  id?: string,
): Workspace {
  const dependency = {
    id: id ?? crypto.randomUUID(),
    name: required(name, 'a dependency name'),
    instructions,
  }
  return {
    ...workspace,
    dependencies: id
      ? workspace.dependencies.map((d) => (d.id === id ? dependency : d))
      : [...workspace.dependencies, dependency],
  }
}

export function counts(workspace: Workspace) {
  const available = workspace.documents.filter((d) => d.original).length
  return {
    conversations: workspace.conversations.length,
    available,
    missing: workspace.documents.filter(needsOriginal).length,
    active: workspace.decisions.filter((d) => !d.supersededBy).length,
  }
}
