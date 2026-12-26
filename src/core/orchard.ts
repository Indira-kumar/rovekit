import data from '../../fixtures/orchard-claude.json?raw'
import rules from '../../fixtures/rules.md?raw'
import { makeOriginal } from './bytes'
import { claude, mergeConversations } from './claude'
import {
  addDecision,
  createWorkspace,
  reconnect,
  saveDependency,
  saveGap,
  saveNote,
  updateContext,
} from './workspace'

export async function createOrchard() {
  const [architecture, offline] = claude.preview(data)
  if (!architecture || !offline) throw new Error('The example conversations are unavailable.')
  let { workspace } = mergeConversations(createWorkspace('Orchard'), [architecture, offline])

  workspace = updateContext(workspace, {
    title: 'Orchard',
    goal: 'Build an offline booking app for a community garden.',
    instructions: 'Treat reservations as half-open intervals. Adjacent bookings are valid.',
    state:
      'The booking form saves reservations locally. It still accepts overlaps on the same plot.',
    nextTask:
      'Write a failing test for overlapping reservations on the same plot, then implement the smallest fix.',
  })
  workspace = addDecision(workspace, 'Use PostgreSQL for reservations.', {
    conversationId: architecture.id,
    messageId: architecture.messages[1]!.id,
  })
  workspace = addDecision(
    workspace,
    'Use SQLite so bookings work without a network connection.',
    { conversationId: offline.id, messageId: offline.messages[0]!.id },
    workspace.decisions[0]!.id,
  )

  const rulesFile = workspace.documents.find((d) => d.name === 'rules.md')!
  const inventory = workspace.documents.find((d) => d.name === 'plots.csv')!
  workspace = reconnect(
    workspace,
    rulesFile.id,
    await makeOriginal(new TextEncoder().encode(rules)),
  )
  workspace = saveGap(
    workspace,
    'The plot inventory is unavailable. Use synthetic plot IDs until it is supplied.',
    inventory.id,
  )
  workspace = saveDependency(
    workspace,
    'Calendar integration',
    'The previous tool had calendar access. Set it up manually and verify it with a test booking.',
  )
  return saveNote(workspace, 'Ask the garden committee about the spare tablet. PRIVATE_482')
}
