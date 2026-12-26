import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { backup, button, dataStored, expect, home, openExample, restore, test } from './browser'

test('Orchard switches offline with five approvals and recovers two independent snapshots', async ({
  page,
  browser,
  guardNetwork,
  baseURL,
}) => {
  // Observe the exact clipboard payload without changing a developer's clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          Object.assign(window, { copied: text })
        },
      },
    })
  })
  await openExample(page)
  const stored = await dataStored(page)
  expect(stored.includes('OTHER_WORKSPACE_917')).toBe(false)
  expect(stored.includes('PRIVATE_482')).toBe(true)
  await button(page, 'View source').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Use SQLite')
  await expect(dialog).toContainText('PostgreSQL')
  await button(page, 'Open conversation').click()
  await expect(page.locator('article.highlighted')).toBeFocused()
  await expect(page.getByText(/On plot N01, 09:00/)).toContainText('09:30–10:30')
  const first = await backup(page)
  expect(first.json.includes('OTHER_WORKSPACE_917')).toBe(false)
  expect(first.json.includes('PRIVATE_482')).toBe(true)
  expect(first.snapshot.workspace.conversations).toHaveLength(2)
  await button(page, 'Continue elsewhere').click()
  const choices = page.getByRole('checkbox', { checked: true })
  await expect(choices).toHaveCount(0)
  await expect(button(page, 'Preview brief')).toBeDisabled()
  await expect(page.getByRole('row')).toHaveCount(15)
  const totals = page.getByText(/Private backup · .* items total/)
  await expect(totals).toContainText(
    '11 preserved, 1 reference only, 1 description only, 1 unknown. 14 items total.',
  )
  await expect(page.getByRole('row', { name: /Superseded decision/ })).toContainText('Excluded')
  await expect(page.getByRole('row', { name: /Calendar integration/ })).toContainText(
    'Manual setup',
  )
  await expect(page.getByRole('row', { name: /Provider-native/ })).toContainText('Unknown')
  await expect(page.getByRole('row', { name: /rules.md/ })).toContainText('Digest match')
  const plots = page.getByRole('row', { name: /plots.csv/ })
  await expect(plots).toContainText('Reference only')
  for (const field of [
    'Project & goal',
    'Current decision',
    'Instructions',
    'Next task',
    'Known gap',
  ]) {
    await page.getByRole('checkbox', { name: 'Include ' + field }).check()
  }
  await expect(choices).toHaveCount(5)
  await expect(page.getByText('5 of 14 items in brief')).toBeVisible()
  await button(page, 'Preview brief').click()
  const preview = dialog.getByLabel('Outgoing Markdown')
  const outgoing = await preview.inputValue()
  expect(outgoing).toContain('Orchard')
  expect(outgoing).toContain('SQLite')
  expect(outgoing).toContain('half-open intervals')
  expect(outgoing).toContain('Adjacent bookings are valid.')
  expect(outgoing).toContain('Write a failing test')
  expect(outgoing).toContain('synthetic plot IDs')
  expect(/OTHER_WORKSPACE_917|PRIVATE_482|PostgreSQL|base64|Calendar/.test(outgoing)).toBe(false)
  const edited = outgoing + '\n\nKeep tests local. 🪴'
  await preview.fill(edited)
  for (const [target, label] of [
    ['ChatGPT', 'Copy for ChatGPT'],
    ['Another model', 'Copy for another model'],
  ] as const) {
    await dialog.getByLabel('Destination').selectOption(target)
    await button(page, label).click()
    await expect(dialog.getByRole('status')).toContainText('Copied')
    expect(await page.evaluate(() => Reflect.get(window, 'copied'))).toBe(edited)
  }
  await dialog.getByLabel('Destination').selectOption('Codex')
  const [md] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download for Codex').click(),
  ])
  expect(await readFile(await md.path(), 'utf8')).toBe(edited)
  await page.keyboard.press('Escape')
  await plots.getByRole('button', { name: 'Locate original' }).click()
  const [csv] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('link', { name: /example plots.csv/ }).click(),
  ])
  const bytes = await readFile(await csv.path())
  expect(bytes.equals(await readFile('public/examples/plots.csv'))).toBe(true)
  await dialog
    .getByLabel('Choose local file')
    .setInputFiles({ name: 'plots.csv', mimeType: 'text/csv', buffer: bytes })
  await expect(dialog).toContainText('No recorded digest')
  await button(page, 'Reconnect file').click()
  await expect(plots).toContainText('User supplied')
  await expect(page.getByText('No missing files')).toBeVisible()
  await expect(choices).toHaveCount(4)
  await expect(page.getByText('4 of 14 items in brief')).toBeVisible()
  await expect(totals).toContainText(
    '12 preserved, 0 reference only, 1 description only, 1 unknown. 14 items total.',
  )
  await button(page, 'Preview brief').click()
  const refreshed = await preview.inputValue()
  expect(refreshed).toContain('SQLite')
  expect(refreshed).not.toMatch(/Known gap|Keep tests local|PostgreSQL|PRIVATE_482/)
  await page.keyboard.press('Escape')
  const second = await backup(page)
  expect(second.json.includes('OTHER_WORKSPACE_917')).toBe(false)

  const clean = await browser.newContext({ baseURL, serviceWorkers: 'block' })
  try {
    await guardNetwork(clean)
    const recovery = await clean.newPage()
    await recovery.goto('/')
    await expect(recovery.getByText('No saved workspaces yet')).toBeVisible()
    const copies = new Set<string>()
    for (const [file, missing] of [
      [second, false],
      [first, true],
    ] as const) {
      await restore(recovery, file.json)
      copies.add(recovery.url())
      const confirmation = recovery.getByRole('dialog')
      await expect(confirmation.locator('time')).toHaveAttribute(
        'datetime',
        file.snapshot.snapshotAt,
      )
      await expect(confirmation).toContainText(missing ? 'plots.csv' : 'No missing files')
      if (!missing)
        await expect(confirmation).toContainText('User supplied · plots.csv (no prior digest)')
      await button(recovery, 'Open restored workspace').click()
      const again = await backup(recovery)
      expect(isDeepStrictEqual(again.snapshot.workspace, file.snapshot.workspace)).toBe(true)
      if (!missing) {
        for (const doc of again.snapshot.workspace.documents) {
          const wanted = doc.name === 'rules.md' ? await readFile('fixtures/rules.md') : bytes
          expect(Buffer.from(doc.original!.base64, 'base64').equals(wanted)).toBe(true)
        }
      }
      await home(recovery)
    }
    expect(copies.size).toBe(2)
    const saved = recovery.getByRole('listitem')
    await expect(saved).toHaveCount(2)
    await saved
      .filter({ hasText: '2 available documents' })
      .getByRole('button', { name: /^Open/ })
      .click()
    expect(
      isDeepStrictEqual((await backup(recovery)).snapshot.workspace, second.snapshot.workspace),
    ).toBe(true)
  } finally {
    await clean.close()
  }
})
