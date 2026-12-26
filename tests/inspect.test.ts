import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Snapshot, Workspace } from '../src/core/model'

const reader = new URL('../tools/inspect.mjs', import.meta.url)
const valid = readFileSync(new URL('../fixtures/valid-v1.json', import.meta.url), 'utf8')
const broken = readFileSync(new URL('../fixtures/broken-v1.json', import.meta.url), 'utf8')

function inspect(backup: string | Uint8Array, args = ['backup.json']) {
  const cwd = mkdtempSync(join(tmpdir(), 'rovekit-inspect-'))
  try {
    copyFileSync(reader, join(cwd, 'inspect.mjs'))
    writeFileSync(join(cwd, 'backup.json'), backup)
    const result = spawnSync(process.execPath, ['inspect.mjs', ...args], {
      cwd,
      encoding: 'utf8',
      env: {},
      timeout: 5000,
    })
    if (result.error) throw result.error
    expect(readdirSync(cwd).sort()).toEqual(['backup.json', 'inspect.mjs'])
    return result
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

function changed(edit: (w: Workspace) => void): string {
  const snapshot: Snapshot = JSON.parse(valid)
  edit(snapshot.workspace)
  return JSON.stringify(snapshot)
}

function expectFailure(backup: string | Uint8Array, message: RegExp, args?: string[]) {
  const result = inspect(backup, args)
  expect(result.status).toBe(1)
  expect(result.stdout).toBe('')
  expect(result.stderr).toMatch(message)
  expect(result.stderr).not.toMatch(/Cedar Trail|PRIVATE_|at .*inspect\.mjs/)
}

describe('standalone Node reader in a directory containing only the script and backup', () => {
  it('finds the current decision, next task, available bytes and exact missing source', () => {
    const { status, stdout, stderr } = inspect(valid)
    expect(status).toBe(0)
    expect(stderr).toBe('')
    expect(stdout).toContain('Project: Cedar Trail counts')
    expect(stdout).toContain('Keep counts offline instead.')
    expect(stdout).toContain('Test the counter in airplane mode.')
    expect(stdout).toContain('guide.txt (25 bytes, stored SHA-256 OK')
    expect(stdout).toContain('Missing original: waypoints.csv')
    expect(stdout).toContain('message 00000000-0000-4000-8000-000000000004, file index 0')
    expect(stdout).toContain('Use sample locations')
    expect(stdout).not.toMatch(/Send every count|Private rehearsal|Here is|VGFrZS|Oak,2/)
  })

  it('fails before printing any summary when the fixture has one damaged byte', () => {
    expectFailure(broken, /documents\[0\].*SHA-256 digest mismatch/)
  })

  it.each([
    ['unknown', 'user supplied, no source digest'],
    ['different', 'user supplied, source digest differs'],
    ['equal', 'matches recorded source digest'],
  ])('reports a replacement with %s expected digest and any remaining gap', (kind, label) => {
    const json = changed((w) => {
      const doc = w.documents[1]!
      const data = Buffer.from('station,km\nOak,2\n')
      const sha256 = createHash('sha256').update(data).digest('hex')
      doc.original = { base64: data.toString('base64'), size: data.length, sha256 }
      doc.expectedSha256 = kind === 'unknown' ? null : kind === 'equal' ? sha256 : 'a'.repeat(64)
      w.gaps.push({ id: 'weather', text: 'Check the forecast.', documentId: null })
    })
    const { status, stdout } = inspect(json)
    expect(status).toBe(0)
    expect(stdout).toContain('waypoints.csv')
    expect(stdout).toContain(label)
    expect(stdout).toContain('Check the forecast.')
    if (kind === 'different') {
      expect(stdout).toContain('Missing original: waypoints.csv')
      expect(stdout).toContain('Use sample locations')
    } else {
      expect(stdout).not.toMatch(/Use sample locations|Missing original/)
    }
  })

  it('keeps controls in untrusted fields inert and on a single line', () => {
    const json = changed((w) => {
      w.title = 'Trail\nFake project\x1b[2J\u009b\u202e'
      w.nextTask = '<script>never()</script>'
      w.notes[0]!.text = 'PRIVATE_note'
    })
    const { stdout, status } = inspect(json)
    expect(status).toBe(0)
    expect(stdout).toContain('Trail\\nFake project\\u001b[2J\\u009b\\u202e')
    expect(stdout).not.toMatch(/PRIVATE_note|\x1b|\u009b|\u202e/)
    expect(stdout).toContain('<script>never()</script>')
  })

  it('handles missing files, malformed inputs and incompatible versions', () => {
    expectFailure(valid, /Usage/, [])
    expectFailure(valid, /Cannot read/, ['PRIVATE_path.json'])
    expectFailure('{"PRIVATE_bad":', /JSON/)
    expectFailure(new Uint8Array([0xff]), /UTF-8/)
    expectFailure('{"version":2}', /Unsupported version/)
    expectFailure('{"version":1}', /workspace/)
    expectFailure(' '.repeat(25 * 1024 * 1024 + 1), /25 MiB/)
  })

  it.each<[string, (w: Workspace) => void, RegExp]>([
    ['an incorrect size', (w) => w.documents[0]!.original!.size++, /size mismatch/],
    ['an oversized file', (w) => (w.documents[0]!.original!.size = 5 * 1024 * 1024 + 1), /5 MiB/],
    ['a malformed digest', (w) => (w.documents[0]!.original!.sha256 = 'xx'), /SHA-256/],
    [
      'nonzero padding bits',
      (w) => {
        const original = w.documents[0]!.original!
        original.base64 = original.base64.replace(/Cg==$/, 'Ch==')
      },
      /noncanonical base64/,
    ],
    ['a missing attachment', (w) => (w.documents[0]!.original = null), /attachment/],
    ['an invalid gap', (w) => (w.gaps[0]!.documentId = 'absent'), /gap/],
    ['cyclic decisions', (w) => (w.decisions[1]!.supersededBy = 'send'), /cyclic/],
    ['a missing replacement decision', (w) => (w.decisions[0]!.supersededBy = 'absent'), /Broken/],
    ['a missing list', (w) => Reflect.deleteProperty(w, 'documents'), /list/],
  ])('rejects %s', (_reason, change, message) => {
    expectFailure(changed(change), message)
  })
})
