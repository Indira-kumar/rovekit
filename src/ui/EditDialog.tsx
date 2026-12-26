import { useState, type FormEvent } from 'react'
import type { Source, Workspace } from '../core/model'
import {
  addDecision,
  editDecision,
  needsOriginal,
  type ProjectContext,
  saveDependency,
  saveGap,
  saveNote,
  supersede,
  updateContext,
} from '../core/workspace'
import { Actions, Dialog, Field, Problem, useAction } from './common'

export type EditTarget =
  | { kind: 'context' }
  | { kind: 'decision'; id?: string; source?: Source; text?: string }
  | { kind: 'note' | 'dependency' | 'gap'; id?: string }

export type Edit = (target: EditTarget) => void
export type Save = (workspace: Workspace, message: string) => Promise<void>

function otherDecisions(workspace: Workspace, id?: string) {
  return workspace.decisions.filter((d) => d.id !== id && !d.supersededBy)
}

function missingFiles(workspace: Workspace) {
  return workspace.documents.filter(needsOriginal)
}

function apply(workspace: Workspace, target: EditTarget, form: HTMLFormElement) {
  function value(key: string) {
    const field = form.elements.namedItem(key)
    if (field instanceof HTMLSelectElement) return field.value
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return ''
    // Text areas present LF even for CRLF input. Keep the original string
    // when a user changes a different field or just updates a link.
    return field.value === field.defaultValue.replace(/\r\n?/g, '\n')
      ? field.defaultValue
      : field.value
  }
  // Resolve positions against the same immutable list instead of round-tripping IDs.
  function selectedId(key: string, choices: { id: string }[]) {
    const index = value(key)
    return index ? choices[Number(index)]?.id : undefined
  }
  const text = value('text')
  switch (target.kind) {
    case 'context': {
      const changes: Partial<ProjectContext> = {}
      for (const key of ['title', 'goal', 'instructions', 'state', 'nextTask'] as const) {
        const next = value(key)
        if (next !== workspace[key]) changes[key] = next
      }
      return updateContext(workspace, changes)
    }
    case 'decision': {
      const related = selectedId('related', otherDecisions(workspace, target.id))
      if (!target.id) return addDecision(workspace, text, target.source ?? null, related)
      const edited = editDecision(workspace, target.id, text)
      return related ? supersede(edited, target.id, related) : edited
    }
    case 'note':
      return saveNote(workspace, text, target.id)
    case 'gap':
      return saveGap(
        workspace,
        text,
        selectedId('document', missingFiles(workspace)) ?? null,
        target.id,
      )
    case 'dependency':
      return saveDependency(workspace, value('name'), text, target.id)
  }
}

function editor(workspace: Workspace, target: EditTarget) {
  switch (target.kind) {
    case 'context':
      return {
        title: 'Edit project context',
        fields: (
          <>
            <Field
              name="title"
              label="Workspace name"
              value={workspace.title}
              rows={/[\r\n]/.test(workspace.title) ? 2 : 0}
              start
              required
            />
            <Field
              name="goal"
              label="Project goal"
              value={workspace.goal}
              rows={2}
              placeholder="What are you building, and for whom?"
            />
            <Field
              name="instructions"
              label="Instructions"
              value={workspace.instructions}
              rows={3}
              placeholder="Rules the next tool should follow"
            />
            <Field
              name="state"
              label="Current state"
              value={workspace.state}
              rows={2}
              placeholder="What works so far?"
            />
            <Field
              name="nextTask"
              label="Next task"
              value={workspace.nextTask}
              rows={2}
              placeholder="One concrete next step"
            />
          </>
        ),
      }
    case 'decision': {
      const current = workspace.decisions.find((d) => d.id === target.id)
      const others = otherDecisions(workspace, target.id)
      return {
        title: current ? 'Edit decision' : 'Add decision',
        fields: (
          <>
            <Field
              name="text"
              label="Decision"
              value={current?.text ?? target.text}
              rows={4}
              placeholder="What did you decide and why?"
              start
              required
            />
            {(current?.source || target.source) && (
              <small>The source message stays linked in your private workspace.</small>
            )}
            {others.length > 0 && (
              <label className="field">
                {current ? 'Superseded by' : 'Replaces an earlier decision'}
                <select name="related" defaultValue="">
                  <option value="">{current ? 'Keep active' : 'None'}</option>
                  {others.map((d, index) => (
                    <option key={d.id} value={index}>
                      {d.text}
                    </option>
                  ))}
                </select>
                <small>Superseded decisions stay in the backup and are excluded from briefs.</small>
              </label>
            )}
          </>
        ),
      }
    }
    case 'note': {
      const note = workspace.notes.find((n) => n.id === target.id)
      return {
        title: note ? 'Edit private note' : 'Add private note',
        fields: (
          <>
            <p>
              Only saved in this workspace and its unencrypted backups. Private notes are excluded
              from every brief.
            </p>
            <Field name="text" label="Private note" value={note?.text} rows={5} start required />
          </>
        ),
      }
    }
    case 'dependency': {
      const dependency = workspace.dependencies.find((d) => d.id === target.id)
      return {
        title: dependency ? 'Edit dependency' : 'Add dependency',
        fields: (
          <>
            <p>Record what needs manual setup. Leave out passwords, keys and tokens.</p>
            <Field
              name="name"
              label="Dependency name"
              value={dependency?.name}
              rows={/[\r\n]/.test(dependency?.name ?? '') ? 2 : 0}
              placeholder="e.g. Calendar integration"
              start
              required
            />
            <Field
              name="text"
              label="Setup instructions"
              value={dependency?.instructions}
              rows={4}
              placeholder="How can someone set it up and verify it?"
            />
          </>
        ),
      }
    }
    case 'gap': {
      const gap = workspace.gaps.find((g) => g.id === target.id)
      const missing = missingFiles(workspace)
      return {
        title: gap ? 'Edit gap' : 'Add gap',
        fields: (
          <>
            <Field
              name="text"
              label="Known gap"
              value={gap?.text}
              rows={4}
              placeholder="What is missing and how should the next person proceed?"
              start
              required
            />
            {missing.length > 0 && (
              <label className="field">
                Related missing file
                <select
                  name="document"
                  defaultValue={missing.findIndex((d) => d.id === gap?.documentId)}
                >
                  <option value={-1}>None</option>
                  {missing.map((d, index) => (
                    <option key={d.id} value={index}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <small>
                  Reconnecting removes this gap from the brief unless the file differs from a
                  recorded digest.
                </small>
              </label>
            )}
          </>
        ),
      }
    }
  }
}

export function EditDialog({
  workspace,
  target,
  onSave,
  onClose,
}: {
  workspace: Workspace
  target: EditTarget
  onSave: Save
  onClose: () => void
}) {
  const { run, busy, error } = useAction()
  const [confirm, setConfirm] = useState(false)
  const { title, fields } = editor(workspace, target)
  const removable = target.kind !== 'context' && target.kind !== 'decision' && target.id

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    void run(() => onSave(apply(workspace, target, form), 'Changes saved locally.'))
  }

  function remove() {
    if (!removable) return
    const next = { ...workspace }
    if (target.kind === 'gap') next.gaps = workspace.gaps.filter((g) => g.id !== removable)
    if (target.kind === 'dependency')
      next.dependencies = workspace.dependencies.filter((d) => d.id !== removable)
    if (target.kind === 'note') next.notes = workspace.notes.filter((n) => n.id !== removable)
    void run(() => onSave(next, 'Removed from this workspace.'))
  }

  return (
    <Dialog busy={busy} title={title} onClose={onClose}>
      <form autoComplete="off" onSubmit={submit}>
        <div className="dialog-body stack">
          {fields}
          {removable &&
            (confirm ? (
              <div className="stack tight">
                <p>
                  Remove this item from your workspace? Previous backups will keep their copies.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="button compact"
                    onClick={() => setConfirm(false)}
                  >
                    Keep item
                  </button>
                  <button
                    type="button"
                    className="button compact danger"
                    disabled={busy}
                    onClick={remove}
                  >
                    Confirm removal
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  className="text-button remove"
                  onClick={() => setConfirm(true)}
                >
                  Remove {target.kind}
                </button>
              </div>
            ))}
          <Problem>{error}</Problem>
        </div>
        <Actions onClose={onClose}>
          <button className="button primary" disabled={busy} type="submit">
            Save changes
          </button>
        </Actions>
      </form>
    </Dialog>
  )
}
