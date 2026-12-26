import { isDeepStrictEqual } from 'node:util'
import { readFile } from 'node:fs/promises'
import { MAX_DOCUMENT, MAX_IMPORT, MAX_SNAPSHOT } from '../../src/core/model'
import { backup, button, dataStored, expect, home, openExample, restore, test } from './browser'

const json = (content: string | Buffer) => ({
  name: 'input.json',
  mimeType: 'application/json',
  buffer: Buffer.isBuffer(content) ? content : Buffer.from(content),
})

test('broken or oversized inputs leave existing data unchanged and allow retry', async ({
  page,
}) => {
  await openExample(page)
  await home(page)
  const before = await dataStored(page)
  await button(page, 'Restore backup').click()
  const dialog = page.getByRole('dialog')
  const valid = await readFile('fixtures/valid-v1.json', 'utf8')
  for (const [file, message] of [
    [json('{"version":'), /Invalid JSON/],
    [json('{"version":7}'), /Unsupported backup version/],
    [json(await readFile('fixtures/broken-v1.json')), /SHA-256/],
    [json(valid.replace('"messageId":', '"messageId":"missing", "extra":')), /Unexpected field/],
    [json(Buffer.alloc(MAX_SNAPSHOT + 1)), /25 MiB/],
  ] as const) {
    await dialog.getByLabel('Choose backup').setInputFiles(file)
    await expect(dialog.getByRole('alert')).toHaveText(message)
    await expect(button(page, 'Restore as new workspace')).toBeDisabled()
    expect((await dataStored(page)) === before).toBe(true)
  }
  await page.keyboard.press('Escape')
  await button(page, 'New workspace').click()
  for (const [file, message] of [
    [json('{'), /Malformed JSON/],
    [json('[]'), /No conversations/],
    [json('{"chats":[]}'), /array/],
    [json(Buffer.alloc(MAX_IMPORT + 1)), /20 MiB/],
  ] as const) {
    await dialog.getByLabel('Choose conversations.json').setInputFiles(file)
    await expect(dialog.getByRole('alert')).toHaveText(message)
    await button(page, 'Remove file').click()
    expect((await dataStored(page)) === before).toBe(true)
  }
  await page.keyboard.press('Escape')
  await restore(page, valid)
  await button(page, 'Open restored workspace').click()
  expect(
    isDeepStrictEqual((await backup(page)).snapshot.workspace, JSON.parse(valid).workspace),
  ).toBe(true)
})

test('upgrades stale library counts before opening or editing a workspace', async ({ page }) => {
  const { workspace, snapshotAt } = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  const digest = 'a'.repeat(64)
  workspace.conversations[0].chat_messages[2].attachments[0].sha256 = digest
  workspace.documents[1].expectedSha256 = digest
  workspace.documents[1].original = workspace.documents[0].original

  // Seed the previous local database before the application first opens it.
  await page.route('**/seed', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html></html>' }),
  )
  await page.goto('/seed')
  await page.evaluate(
    ({ workspace, snapshotAt }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('rovekit', 1)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () => {
          const entries = request.result.createObjectStore('entries', { keyPath: 'key' })
          const data = request.result.createObjectStore('workspaces')
          for (const key of ['first', 'second']) {
            entries.add({
              key,
              revision: 3,
              updatedAt: snapshotAt,
              restoredFrom: snapshotAt,
              example: false,
              title: workspace.title,
              counts: { conversations: 1, active: 1, available: 2, missing: 0 },
            })
            data.add(workspace, key)
          }
        }
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
      }),
    { workspace, snapshotAt },
  )
  await page.goto('/')
  const copies = page.getByRole('button', { name: /Open Cedar Trail counts/ })
  await expect(copies).toHaveCount(2)
  await expect(copies.filter({ hasText: '1 missing original' })).toHaveCount(2)
  await copies.first().click()
  expect(isDeepStrictEqual((await backup(page)).snapshot.workspace, workspace)).toBe(true)
})

test('restores raw timestamps accepted by another browser without rewriting them', async ({
  page,
}) => {
  const sample = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  const chat = sample.workspace.conversations[0]
  chat.updated_at = '2026-03-02T08:01:00z'
  chat.chat_messages[0].created_at = 'March 2, 2026 08:01 UTC'
  await page.goto('/')
  await restore(page, JSON.stringify(sample))
  await button(page, 'Open restored workspace').click()
  expect(isDeepStrictEqual((await backup(page)).snapshot.workspace, sample.workspace)).toBe(true)
})

test('a 25 MiB restore works, and a change that would exceed the backup limit never commits', async ({
  page,
}) => {
  test.slow()
  const sample = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  // An opaque source field keeps this large fixture off screen.
  sample.snapshotAt = '2026-06-05T17:00:00Z'
  sample.workspace.conversations[0].opaque = ''
  sample.workspace.conversations[0].opaque = 'x'.repeat(
    MAX_SNAPSHOT - Buffer.byteLength(JSON.stringify(sample)),
  )
  const compact = JSON.stringify(sample)
  expect(Buffer.byteLength(compact)).toBe(MAX_SNAPSHOT)
  await page.goto('/')
  await restore(page, compact)
  await button(page, 'Open restored workspace').click()
  await button(page, 'Attach').click()
  const dialog = page.getByRole('dialog')
  for (const size of [MAX_DOCUMENT + 1, MAX_DOCUMENT]) {
    await dialog.getByLabel('Choose local file').setInputFiles({
      name: 'bytes.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc(size),
    })
    if (size > MAX_DOCUMENT) {
      await expect(dialog.getByRole('alert')).toContainText('5 MiB')
      await expect(button(page, 'Attach document')).toBeDisabled()
    } else {
      await button(page, 'Attach document').click()
      await expect(dialog.getByRole('alert')).toContainText('25 MiB')
    }
  }
  await page.keyboard.press('Escape')
  await page.reload()
  const after = await backup(page)
  expect(isDeepStrictEqual(after.snapshot.workspace, sample.workspace)).toBe(true)
})

test('two open tabs cannot lose an edit or resurrect a deleted copy', async ({ page, context }) => {
  await openExample(page)
  const other = await context.newPage()
  await other.goto(page.url())
  await button(other, 'Edit context').click()
  await other.getByLabel('Next task').fill('Old tab edit')
  await button(page, 'Edit context').click()
  await page.getByLabel('Next task').fill('New committed task')
  await button(page, 'Save changes').click()
  await expect(page.getByText('New committed task')).toBeVisible()
  await button(other, 'Save changes').click()
  await expect(other.getByRole('alert')).toContainText('changed in another tab')
  await other.reload()
  await expect(other.getByText('New committed task')).toBeVisible()
  await home(page)
  await button(page, 'Delete Orchard').click()
  await expect(page.getByRole('dialog')).toContainText('Downloaded backups')
  await button(page, 'Cancel').click()
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await button(page, 'Delete Orchard').click()
  await button(page, 'Delete workspace').click()
  await expect(page.getByText('No saved workspaces yet')).toBeVisible()
  await button(other, 'Add note').click()
  await other.getByRole('textbox', { name: 'Private note' }).fill('A draft on a deleted copy')
  await button(other, 'Save changes').click()
  await expect(other.getByRole('alert')).toContainText('changed in another tab')
  expect((await dataStored(page)).includes('PRIVATE_482')).toBe(false)
})

test('a quota failure creates no partial copy and the same restore can be retried', async ({
  page,
  context,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Quota injection uses the Chromium DevTools protocol.')
  // Chromium reserves space after the first write, so establish the cap first.
  await page.goto('/')
  await button(page, 'Restore backup').click()
  const before = await dataStored(page)
  const session = await context.newCDPSession(page)
  await session.send('Storage.overrideQuotaForOrigin', { origin: baseURL!, quotaSize: 1 })
  await page.getByLabel('Choose backup').setInputFiles('fixtures/valid-v1.json')
  await button(page, 'Restore as new workspace').click()
  await expect(page.getByRole('alert')).toContainText(/storage is full/i)
  expect((await dataStored(page)) === before).toBe(true)
  await session.send('Storage.overrideQuotaForOrigin', { origin: baseURL! })
  await session.detach()
  await button(page, 'Restore as new workspace').click()
  await button(page, 'Open restored workspace').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Cedar Trail counts' })).toBeVisible()
  await home(page)
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('each example is a new local project with no approvals carried over', async ({ page }) => {
  await openExample(page)
  const first = (await backup(page)).snapshot.workspace.id
  await button(page, 'Portability report').click()
  await page.getByRole('checkbox', { name: 'Include Next task' }).check()
  await home(page)
  await button(page, 'Try an example').click()
  const second = (await backup(page)).snapshot.workspace.id
  expect(first).not.toEqual(second)
  await button(page, 'Portability report').click()
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await home(page)
  await expect(page.getByRole('listitem')).toHaveCount(2)
})
