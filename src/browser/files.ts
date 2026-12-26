import { MAX_DOCUMENT, MAX_IMPORT, MAX_SNAPSHOT, MiB } from '../core/model'

function checkSize(file: File, limit: number, help: string) {
  if (file.size > limit) {
    throw new Error(`This file exceeds the ${limit / MiB} MiB limit. ${help}`)
  }
}

export async function readJsonFile(file: File, kind: 'import' | 'restore') {
  if (kind === 'import') {
    checkSize(file, MAX_IMPORT, 'Choose a smaller, extracted Claude conversations.json array.')
  } else {
    checkSize(file, MAX_SNAPSHOT, 'Choose a smaller RoveKit backup.')
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error(
      'Could not read UTF-8 text. Extract the JSON file from its archive and try again.',
    )
  }
}

export async function readDocument(file: File) {
  checkSize(file, MAX_DOCUMENT, 'Choose a smaller document or record a gap instead.')
  return new Uint8Array(await file.arrayBuffer())
}

export function safeName(name: string) {
  // User-supplied names can contain paths, controls and right-to-left overrides.
  return (
    name
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^[.-]+/, '')
      .slice(0, 96) || 'workspace'
  )
}

export function download(name: string, data: string | Uint8Array, type: string) {
  const blob = new Blob([typeof data === 'string' ? data : new Uint8Array(data)], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser may begin the download after the event loop returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
