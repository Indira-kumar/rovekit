import variant from '../../fixtures/claude-variant.json' with { type: 'json' }
import { backup, button, dataStored, expect, openExample, test } from './browser'

const payload =
  '<img src="https://invalid.example/test" onerror="window.injected=1"> [image](https://invalid.example/)'
const selected = {
  ...variant[0]!,
  account: { name: 'Account metadata should stay private' },
  chat_messages: [
    ...variant[0]!.chat_messages,
    {
      uuid: 'untrusted-text',
      sender: 'human',
      text: payload,
      parent_message_uuid: 'choice-b',
    },
  ],
}
const input = (value: unknown) => ({
  name: 'a-filename-does-not-pick-a-workspace.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(value)),
})

test('only selected raw records persist, with branch evidence and inert markup', async ({
  page,
}) => {
  await page.goto('/')
  await button(page, 'New workspace').click()
  await page.getByLabel('Workspace name').fill('Exhibit')
  await page.getByLabel('Choose conversations.json').setInputFiles(input([selected, variant[1]]))
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await expect(button(page, 'Create and import')).toBeDisabled()
  await expect(dialog).toContainText('Review branches')
  await dialog.getByRole('checkbox', { name: /Museum map/ }).check()
  await expect(dialog.getByRole('status')).toContainText('1 of 2 selected for Exhibit')
  await button(page, 'Create and import').click()
  await page.getByRole('heading', { level: 1, name: 'Exhibit' }).waitFor()
  const stored = await dataStored(page)
  expect(stored.includes('UNSELECTED_POSTER_604')).toBe(false)
  expect(stored.includes('Account metadata')).toBe(true)
  const initial = await backup(page)
  expect(initial.snapshot.workspace.conversations).toEqual([selected])
  expect(initial.json.includes('poster.png')).toBe(false)
  await page.getByRole('button', { name: /Conversations 1/ }).click()
  await expect(page.getByText(/Reply to message 1/)).toHaveCount(2)
  await expect(page.getByText(/Unsupported content blocks/)).toBeVisible()
  await expect(page.getByText('Legacy copy of the request.')).toHaveCount(0)
  await expect(page.getByText(payload)).toBeVisible()
  await expect(page.getByRole('main').locator('img,script,iframe')).toHaveCount(0)
  expect(await page.evaluate(() => Reflect.get(window, 'injected'))).toBeUndefined()
  await page.getByLabel('Search conversations').fill('missing search text')
  await expect(page.getByText('No matching conversations')).toBeVisible()
  await page.getByLabel('Search conversations').fill('west entrance')
  await button(page, 'Make decision').nth(1).click()
  await page.getByRole('textbox', { name: 'Decision' }).fill('Start at the west entrance.')
  await button(page, 'Save changes').click()
  await button(page, 'Make decision').nth(2).click()
  await page.getByLabel('Replaces an earlier decision').selectOption({ index: 1 })
  await button(page, 'Save changes').click()
  await button(page, 'Overview').click()
  await button(page, 'View source').click()
  await expect(dialog).toContainText('east entrance')
  await expect(dialog).toContainText('Replaces')
  await page.keyboard.press('Escape')
  await button(page, 'Inspect history').click()
  await expect(dialog).toContainText('west entrance')
  await expect(dialog).toContainText('Replaced by')
  await page.keyboard.press('Escape')
  const revised = (await backup(page)).snapshot.workspace
  expect(revised.decisions[1]?.source).toEqual({
    conversationId: selected.uuid,
    messageId: 'choice-b',
  })
  expect(revised.decisions[0]?.supersededBy).toBe(revised.decisions[1]?.id)
  await page.getByRole('button', { name: /Conversations 1/ }).click()
  for (const [record, result] of [
    [selected, /Duplicate · Already saved/],
    [{ ...selected, name: 'Revision' }, /Conflict · This ID has different content/],
  ] as const) {
    await button(page, 'Import conversations').click()
    await dialog.getByLabel('Choose conversations.json').setInputFiles(input([record]))
    await expect(dialog.getByRole('checkbox')).toBeDisabled()
    await expect(button(page, 'Import selected')).toBeDisabled()
    await expect(dialog).toContainText(result)
    await page.keyboard.press('Escape')
    expect((await backup(page)).snapshot.workspace).toEqual(revised)
  }
  await button(page, 'Import conversations').click()
  const revisedChat = { ...selected, name: 'Revision' }
  const extra = { uuid: 'extra', name: 'More maps', chat_messages: [] }
  await dialog.getByLabel('Choose conversations.json').setInputFiles(input([revisedChat, extra]))
  await expect(dialog.getByRole('checkbox', { name: /Revision/ })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /More maps/ }).check()
  await expect(dialog.getByRole('status')).toContainText('1 of 2 selected for Exhibit')
  await button(page, 'Import selected').click()
  const merged = (await backup(page)).snapshot.workspace
  expect(merged).toEqual({ ...revised, conversations: [selected, extra] })
})

test('excerpts require manual selection and exclude surrounding history and file metadata', async ({
  page,
}) => {
  await openExample(page)
  await button(page, 'Portability report').click()
  const dialog = page.getByRole('dialog')
  await page
    .getByRole('row', { name: /Offline storage/ })
    .getByRole('button', { name: /specific excerpt/ })
    .click()
  await expect(button(page, 'Include selected excerpt')).toBeDisabled()
  await dialog.getByLabel('Source message').selectOption({ index: 1 })
  const source = dialog.getByLabel('Message text')
  const original = await source.inputValue()
  await source.focus()
  await source.press('x')
  expect((await source.inputValue()) === original).toBe(true)
  await expect(button(page, 'Include selected excerpt')).toBeDisabled()
  await source.press('Home')
  for (let i = 0; i < 6; i++) await source.press('Shift+ArrowRight')
  await button(page, 'Include selected excerpt').click()
  await button(page, 'Review a text excerpt').click()
  const extract = dialog.getByLabel('Extracted text from the conversation')
  await extract.focus()
  await extract.press('Home')
  for (let i = 0; i < 8; i++) await extract.press('Shift+ArrowRight')
  await button(page, 'Include selected excerpt').click()
  await button(page, 'Preview brief').click()
  const brief = await dialog.getByLabel('Outgoing Markdown').inputValue()
  expect(brief).toBe('**Conversation excerpt** — SQLite\n\n**Document excerpt** — # Garden')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Remove excerpt from Offline storage/ }).click()
  await page.getByRole('button', { name: /Remove excerpt from rules.md/ }).click()
  await expect(button(page, 'Preview brief')).toBeDisabled()
})

test('known digests distinguish original bytes from a supplied replacement', async ({ page }) => {
  await page.goto('/')
  await button(page, 'New workspace').click()
  await page.getByLabel('Workspace name').fill('Gallery')
  await page.getByLabel('Choose conversations.json').setInputFiles('fixtures/claude-variant.json')
  await page.getByRole('checkbox', { name: /Museum map/ }).check()
  await button(page, 'Create and import').click()
  await button(page, 'Continue elsewhere').click()
  await button(page, 'Add gap').click()
  await page.getByLabel('Known gap').fill('Use a placeholder key.')
  await page.getByLabel('Related missing file').selectOption({ label: 'key.txt' })
  await button(page, 'Save changes').click()
  const gap = page.getByRole('row', { name: /Known gap/ })
  await gap.getByRole('checkbox').check()
  const row = page.getByRole('row', { name: /key.txt/ })
  await row.getByRole('button', { name: 'Locate original' }).click()
  const file = (text: string) => ({
    name: 'key.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  })
  await page.getByLabel('Choose local file').setInputFiles(file('xyz'))
  await expect(page.getByRole('dialog')).toContainText('digest differs')
  await button(page, 'Reconnect file').click()
  await expect(row).toContainText('User supplied')
  await expect(row).toContainText('Original missing')
  await expect(gap.getByRole('checkbox')).toBeChecked()
  await gap.getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Related missing file').locator('option:checked')).toHaveText(
    'key.txt',
  )
  await button(page, 'Save changes').click()
  await button(page, 'Preview brief').click()
  await expect(page.getByLabel('Outgoing Markdown')).toHaveValue(
    '**Known gap** — Use a placeholder key.',
  )
  await page.keyboard.press('Escape')
  await button(page, 'Back up workspace').click()
  const backupDialog = page.getByRole('dialog')
  await expect(backupDialog).toContainText('1 available document')
  await expect(backupDialog).toContainText('User supplied · key.txt (digest differs)')
  await expect(backupDialog).toContainText(/Missing originals .*key\.txt/)
  await expect(backupDialog).not.toContainText('available original')
  await page.keyboard.press('Escape')
  await row.getByRole('button', { name: 'Review file' }).click()
  await page.getByLabel('Choose replacement file').setInputFiles(file('abc'))
  await expect(page.getByRole('dialog')).toContainText('Matches the recorded')
  await button(page, 'Replace stored file').click()
  await expect(row).toContainText('Digest match')
  await expect(page.getByRole('row', { name: /Resolved gap/ })).toBeVisible()
  await expect(button(page, 'Preview brief')).toBeDisabled()
  expect((await backup(page)).snapshot.workspace.documents[0]?.original?.base64).toBe('YWJj')
})
