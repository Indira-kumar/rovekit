import { expect, test, vi } from 'vitest'
import { readDocument, readJsonFile, safeName } from '../src/browser/files'
import { MAX_DOCUMENT, MAX_IMPORT, MAX_SNAPSHOT } from '../src/core/model'

test('size gates run before reading with separate import and restore limits', async () => {
  const arrayBuffer = vi.fn(async () => new TextEncoder().encode('[]').buffer)
  const oversize = (limit: number) => ({ size: limit + 1, arrayBuffer }) as unknown as File
  await expect(readJsonFile(oversize(MAX_IMPORT), 'import')).rejects.toThrow('20 MiB')
  await expect(readJsonFile(oversize(MAX_SNAPSHOT), 'restore')).rejects.toThrow('25 MiB')
  await expect(readDocument(oversize(MAX_DOCUMENT))).rejects.toThrow('5 MiB')
  expect(arrayBuffer).not.toHaveBeenCalled()
  expect(await readJsonFile(oversize(MAX_SNAPSHOT - 1), 'restore')).toBe('[]')
})

test('invalid UTF-8 fails instead of silently corrupting a raw conversation', async () => {
  const file = new File([new Uint8Array([0xc3, 0x28])], 'broken.json')
  await expect(readJsonFile(file, 'import')).rejects.toThrow('UTF-8')
})

test('generated download names cannot escape to paths or use direction overrides', () => {
  expect(safeName('../../Café\u202e-test')).toBe('Café--test')
  expect(safeName('/..')).toBe('workspace')
})
