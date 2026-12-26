import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeOriginal, makeOriginal } from '../src/core/bytes'
import { MAX_DOCUMENT, type Snapshot } from '../src/core/model'

const valid = readFileSync(new URL('../fixtures/valid-v1.json', import.meta.url), 'utf8')
const broken = readFileSync(new URL('../fixtures/broken-v1.json', import.meta.url), 'utf8')

function sample(json = valid): Snapshot {
  return JSON.parse(json)
}

describe('portable originals', () => {
  it('reproduces the fixture and detects the single changed byte independently', async () => {
    const guide = await makeOriginal(new TextEncoder().encode('Take a count every hour.\n'))
    expect(guide).toEqual(sample().workspace.documents[0]!.original)
    const damaged = sample(broken).workspace.documents[0]!.original!
    expect(damaged.size).toBe(guide.size)
    expect(createHash('sha256').update(decodeOriginal(damaged)).digest('hex')).not.toBe(
      damaged.sha256,
    )
  })

  it('encodes just the input view, including arbitrary binary data, before it changes', async () => {
    const data = new Uint8Array([11, 0, 255, 128, 34])
    const pending = makeOriginal(data.subarray(1, 4))
    data.fill(0)
    const original = await pending
    expect(original).toEqual({
      size: 3,
      base64: 'AP+A',
      sha256: createHash('sha256')
        .update(Buffer.from([0, 255, 128]))
        .digest('hex'),
    })
    expect(decodeOriginal(original)).toEqual(new Uint8Array([0, 255, 128]))
  })

  it('accepts empty files and the exact document limit, and rejects one byte more', async () => {
    for (const length of [0, MAX_DOCUMENT]) {
      const bytes = new Uint8Array(length).fill(0xe3)
      const original = await makeOriginal(bytes)
      expect(original.size).toBe(length)
      expect(original.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
      expect(Buffer.from(decodeOriginal(original)).equals(bytes)).toBe(true)
    }
    await expect(makeOriginal(new Uint8Array(MAX_DOCUMENT + 1))).rejects.toThrow(/5 MiB/)
  })

  it.each([
    ['Zg==', 0],
    ['Zg==', 2],
    ['Zg==', -1],
    ['Zg==', 1.5],
    ['Zg==', MAX_DOCUMENT + 1],
    ['Zg', 1],
    ['Zg =', 1],
    ['Zg\n\t', 1],
    ['Zh==', 1],
    ['????', 1],
  ])('rejects noncanonical base64 or damaged length %j, %i', (base64, size) => {
    expect(() => decodeOriginal({ base64, size, sha256: '' })).toThrow(/size|base64/i)
  })
})
