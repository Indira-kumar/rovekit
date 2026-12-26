// Copy this script and a backup anywhere. Only Node's built-ins are needed.
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'

const MiB = 1024 * 1024
const digest = /^[0-9a-f]{64}$/
const nonblank = (value) => typeof value === 'string' && value.trim().length > 0

class InspectionError extends Error {}

function check(condition, message) {
  if (!condition) throw new InspectionError(message)
}

function readBackup(path) {
  const stat = statSync(path)
  check(stat.isFile(), 'Choose a regular JSON file.')
  check(stat.size <= 25 * MiB, 'Backup exceeds 25 MiB.')
  const bytes = readFileSync(path)
  check(bytes.length <= 25 * MiB, 'Backup exceeds 25 MiB.')
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new InspectionError('Invalid UTF-8 or JSON. Choose an intact workspace backup.')
  }
}

// Keep untrusted text on one line and escape terminal and bidi controls.
function display(value) {
  check(typeof value === 'string', 'Expected text in the workspace summary.')
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(
      /[\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
      (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'),
    )
}

function verify(original, path) {
  const { base64, size, sha256 } = original ?? {}
  check(
    Number.isInteger(size) && size >= 0 && size <= 5 * MiB,
    `${path} has an invalid size (limit 5 MiB).`,
  )
  check(
    typeof base64 === 'string' && base64.length === 4 * Math.ceil(size / 3),
    `${path} has a base64 length or size mismatch.`,
  )
  const bytes = Buffer.from(base64, 'base64')
  check(bytes.length === size, `${path} has a decoded size mismatch.`)
  check(bytes.toString('base64') === base64, `${path} has noncanonical base64.`)
  check(
    createHash('sha256').update(bytes).digest('hex') === sha256,
    `${path} has a SHA-256 digest mismatch.`,
  )
}

function activeDecisions(decisions) {
  const links = new Map()
  const active = []
  for (const d of decisions) {
    check(nonblank(d?.id) && nonblank(d.text) && !links.has(d.id), 'Invalid or duplicate decision.')
    links.set(d.id, d.supersededBy)
    if (d.supersededBy === null) active.push(display(d.text))
  }
  const resolved = new Set()
  for (const start of links.keys()) {
    const chain = new Set()
    for (let id = start; id !== null && !resolved.has(id); id = links.get(id)) {
      check(links.has(id) && !chain.has(id), 'Broken or cyclic decision link.')
      chain.add(id)
    }
    for (const id of chain) resolved.add(id)
  }
  return active
}

function section(title, items) {
  return [title, ...(items.length ? items : ['(none)']).map((item) => '  - ' + item)]
}

function inspect(snapshot) {
  check(snapshot?.version === 1, 'Unsupported version. Choose a version 1 backup.')
  const w = snapshot.workspace
  check(
    nonblank(w?.title) && typeof w.nextTask === 'string',
    'Invalid workspace title or next task.',
  )
  check(
    [w.decisions, w.documents, w.gaps].every(Array.isArray),
    'Missing decision, document or gap list.',
  )
  const active = activeDecisions(w.decisions)
  const available = []
  const gaps = []
  const missingById = new Map()
  for (const [i, doc] of w.documents.entries()) {
    const path = `documents[${i}]`
    check(
      nonblank(doc?.id) && nonblank(doc.name) && !missingById.has(doc.id),
      `Invalid or duplicate ${path}.`,
    )
    const { reference, original, expectedSha256 } = doc
    const name = display(doc.name)
    if (reference === null) {
      check(
        original !== null && expectedSha256 === null && doc.extractedText === '',
        `Invalid standalone attachment at ${path}.`,
      )
    } else {
      check(
        nonblank(reference?.conversationId) &&
          nonblank(reference.messageId) &&
          Number.isSafeInteger(reference.index) &&
          reference.index >= 0,
        `Invalid file reference at ${path}.`,
      )
      check(
        expectedSha256 === null ||
          (typeof expectedSha256 === 'string' && digest.test(expectedSha256)),
        `Invalid expected digest at ${path}.`,
      )
    }
    const missing =
      original === null || (expectedSha256 !== null && expectedSha256 !== original?.sha256)
    missingById.set(doc.id, missing)
    if (missing) {
      const { conversationId, messageId, index } = reference
      gaps.push(
        `Missing original: ${name} (conversation ${display(conversationId)}, message ${display(messageId)}, file index ${index})`,
      )
    }
    if (original === null) continue
    verify(original, path)
    let status = 'attached'
    if (reference) {
      status = 'user supplied, no source digest'
      if (expectedSha256 !== null) {
        status =
          expectedSha256 === original.sha256
            ? 'matches recorded source digest'
            : 'user supplied, source digest differs'
      }
    }
    available.push(`${name} (${original.size} bytes, stored SHA-256 OK, ${status})`)
  }
  for (const gap of w.gaps) {
    check(
      nonblank(gap?.text) && (gap.documentId === null || missingById.has(gap.documentId)),
      'Invalid gap or missing document link.',
    )
    if (gap.documentId === null || missingById.get(gap.documentId)) gaps.push(display(gap.text))
  }
  return [
    'Project: ' + display(w.title),
    ...section('Active decisions', active),
    'Next task: ' + (display(w.nextTask) || '(none)'),
    ...section('Available documents', available),
    ...section('Gaps', gaps),
  ].join('\n')
}

try {
  check(process.argv.length === 3, 'Usage: node inspect.mjs <backup.json>')
  console.log(inspect(readBackup(process.argv[2])))
} catch (error) {
  // Never echo raw JSON, paths or stack traces on malformed input.
  console.error(
    error instanceof InspectionError
      ? error.message
      : 'Cannot read backup. Check the file and permissions.',
  )
  process.exitCode = 1
}
