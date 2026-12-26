import { useState } from 'react'
import { Download, ShieldCheck, TriangleAlert } from 'lucide-react'
import { download, readDocument, safeName } from '../browser/files'
import { decodeOriginal, makeOriginal } from '../core/bytes'
import type { DocumentRecord, Original, Workspace } from '../core/model'
import { attach, reconnect } from '../core/workspace'
import { Actions, Dialog, FilePicker, fileSize, Problem, useAction } from './common'
import type { Save } from './EditDialog'
import { Excerpt } from './Excerpt'

interface Props {
  workspace: Workspace
  doc?: DocumentRecord
  example: boolean
  onClose: () => void
  onSave: Save
  onExcerpt?: (text: string) => void
}

export function DocumentDialog({ workspace, doc, example, onClose, onSave, onExcerpt }: Props) {
  const [file, setFile] = useState<{ name: string; original: Original }>()
  const { run, error, busy } = useAction()
  const title = !doc ? 'Attach document' : doc.original ? 'Review document' : 'Locate original'

  function choose(input: File) {
    setFile(undefined)
    void run(async () => {
      const original = await makeOriginal(await readDocument(input))
      setFile({ name: input.name, original })
    })
  }

  function save() {
    if (!file) return
    void run(() => {
      const next = doc
        ? reconnect(workspace, doc.id, file.original)
        : attach(workspace, file.name, file.original)
      return onSave(
        next,
        doc ? 'Document reconnected. Portability report updated.' : 'Document attached.',
      )
    })
  }

  const original = doc?.original
  const matches = doc?.expectedSha256 && original?.sha256 === doc.expectedSha256
  return (
    <Dialog busy={busy} title={title} onClose={onClose} wide={!!doc?.extractedText}>
      <div className="dialog-body stack">
        {doc && (
          <section className="stack tight">
            <h3>{doc.name}</h3>
            {original ? (
              <>
                <p className="success">
                  <ShieldCheck />
                  {!doc.reference
                    ? 'Original retained'
                    : matches
                      ? 'Matches the recorded SHA-256 digest'
                      : 'User supplied'}{' '}
                  · {fileSize(original.size)}
                </p>
                {doc.reference && !matches && (
                  <p>
                    {doc.expectedSha256
                      ? 'The supplied bytes differ from the recorded digest. The original is still missing.'
                      : 'There was no prior digest to verify this as the original.'}
                  </p>
                )}
                <details>
                  <summary>Stored SHA-256</summary>
                  <code>{original.sha256}</code>
                </details>
                <div>
                  <button
                    className="text-button"
                    onClick={() =>
                      download(
                        safeName(doc.name),
                        decodeOriginal(original),
                        'application/octet-stream',
                      )
                    }
                  >
                    <Download /> Download stored file
                  </button>
                  <small>Open downloaded files only if you trust their source.</small>
                </div>
              </>
            ) : (
              <p className="warning">
                <TriangleAlert /> Original missing. Your backup retains the reference
                {doc.extractedText ? ' and extracted text' : ''}.
              </p>
            )}
            {doc.reference && (
              <details>
                <summary>Source reference</summary>
                <p>
                  Conversation <code>{doc.reference.conversationId}</code>
                </p>
                <p>
                  Message <code>{doc.reference.messageId}</code>
                </p>
                {doc.expectedSha256 && (
                  <p>
                    Expected SHA-256 <code>{doc.expectedSha256}</code>
                  </p>
                )}
              </details>
            )}
          </section>
        )}
        {(!doc || doc.reference) && (
          <div className="stack tight">
            {example && doc && !original && (
              <a className="text-button sample-file" href="./examples/plots.csv" download>
                <Download /> Download example plots.csv
              </a>
            )}
            <FilePicker
              label={original ? 'Choose replacement file' : 'Choose local file'}
              hint="Up to 5 MiB · stored only in this workspace"
              disabled={busy}
              onSelect={choose}
            />
            {file && (
              <>
                <p>
                  <strong>{file.name}</strong> · {fileSize(file.original.size)}
                </p>
                {doc && (
                  <p
                    className={doc.expectedSha256 === file.original.sha256 ? 'success' : 'warning'}
                  >
                    {doc.expectedSha256 === file.original.sha256
                      ? 'Matches the recorded SHA-256 digest.'
                      : doc.expectedSha256
                        ? 'The digest differs. The file will be marked as user supplied and the original will remain missing.'
                        : 'No recorded digest. The file will be marked as user supplied.'}
                  </p>
                )}
                {original && (
                  <small>
                    Saving replaces the stored bytes in this copy. Back up first to keep the
                    previous file.
                  </small>
                )}
              </>
            )}
          </div>
        )}
        <Problem>{error}</Problem>
        {doc?.extractedText &&
          (onExcerpt ? (
            <Excerpt
              text={doc.extractedText}
              label="Extracted text from the conversation"
              onSelect={onExcerpt}
            />
          ) : (
            <details>
              <summary>Review extracted text</summary>
              <p className="pre-wrap">{doc.extractedText}</p>
            </details>
          ))}
      </div>
      {(!doc || doc.reference) && (
        <Actions onClose={onClose}>
          <button className="button primary" disabled={!file || busy} onClick={save}>
            {doc ? (original ? 'Replace stored file' : 'Reconnect file') : 'Attach document'}
          </button>
        </Actions>
      )}
    </Dialog>
  )
}
