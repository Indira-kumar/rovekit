import type { Conversation, Workspace } from './model'
import { buildReport, handoffText, type ReportRow } from './report'

// Keep approved text literal in Markdown, including HTML and image/link syntax.
function plain(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\`*\[\]]/g, '\\$&')
}

export function renderMarkdown(
  workspace: Workspace,
  conversations: Conversation[],
  selection: ReadonlyMap<string, string>,
): string {
  const approved = buildReport(workspace, conversations, selection).filter((row) => row.included)
  const keys = new Set(approved.map((row) => row.key))
  const selected = (kind: ReportRow['kind'], id = workspace.id) => keys.has(`${kind}:${id}`)
  const parts: string[] = []
  function line(label: string, text: string) {
    parts.push(`**${label}** — ${plain(text)}`)
  }

  // Report labels, details, source IDs and other evidence are never a data
  // source for the brief. Name each shareable field explicitly.
  if (selected('goal')) {
    const title = workspace.title.trim() ? `**${plain(workspace.title)}**` : ''
    const goal = workspace.goal.trim() ? plain(workspace.goal) : ''
    parts.push([title, goal].filter(Boolean).join('  \n'))
  }
  for (const decision of workspace.decisions) {
    if (selected('decision', decision.id)) line('Decision', decision.text)
  }
  if (selected('instructions')) line('Rule', workspace.instructions)
  if (selected('state')) line('Current state', workspace.state)
  if (selected('nextTask')) line('Next task', workspace.nextTask)
  for (const gap of workspace.gaps) {
    if (selected('gap', gap.id)) line('Known gap', gap.text)
  }
  for (const row of approved) {
    if (row.kind !== 'conversation' && row.kind !== 'document') continue
    const excerpt = selection.get(row.key)
    if (excerpt)
      line(row.kind === 'conversation' ? 'Conversation excerpt' : 'Document excerpt', excerpt)
  }
  return handoffText(parts.join('\n\n'))
}
