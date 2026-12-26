import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { backup, button, dataStored, expect, openExample, restore, test } from './browser'

async function holdWrite(page: Page, release = 'releaseWrite') {
  // Queue a competing write transaction and release it explicitly. This exercises
  // the real async interval between confirming an edit and committing it.
  await page.evaluate(
    (release) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('rovekit')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('entries', 'readwrite')
          const store = tx.objectStore('entries')
          let hold = true
          Reflect.set(window, release, () => {
            hold = false
          })
          const keepAlive = () => {
            Reflect.set(window, release + 'Started', true)
            if (hold) store.get('waiting').onsuccess = keepAlive
          }
          store.get('waiting').onsuccess = keepAlive
          tx.oncomplete = () => db.close()
          resolve()
        }
      }),
    release,
  )
}

for (const action of ['Preview brief', 'Back up workspace']) {
  test(`a delayed ${action} request cannot replace an editor or reinstate approvals`, async ({
    page,
  }) => {
    await openExample(page)
    await button(page, 'Portability report').click()
    await page.getByRole('checkbox', { name: 'Include Instructions' }).check()
    await holdWrite(page)
    try {
      await button(page, action).click()
      await holdWrite(page, 'releaseSecond')
      await button(page, 'Project & goal').click()
      const editor = page.getByRole('dialog', { name: 'Edit project context' })
      await editor.getByLabel('Project goal').fill('Keep this changed goal private.')
      await button(page, 'Save changes').click()
      await page.evaluate(() => Reflect.get(window, 'releaseWrite')())
      // This transaction starts only after the delayed export check completes.
      await page.waitForFunction(() => Reflect.get(window, 'releaseSecondStarted'))
      await expect(editor).toHaveAttribute('aria-busy', 'true', { timeout: 1000 })
    } finally {
      await page.evaluate(() => {
        Reflect.get(window, 'releaseWrite')()
        Reflect.get(window, 'releaseSecond')?.()
      })
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await dataStored(page)).includes('Keep this changed goal private.')).toBe(true)
    await expect(page.getByRole('checkbox', { name: 'Include Project & goal' })).not.toBeChecked()
    await button(page, 'Preview brief').click()
    await expect(page.getByLabel('Outgoing Markdown')).not.toHaveValue(/changed goal/)
  })
}

test('a pending edit cannot be dismissed to change approvals underneath the save', async ({
  page,
}) => {
  await openExample(page)
  await button(page, 'Portability report').click()
  await page.getByRole('checkbox', { name: 'Include Instructions' }).check()
  await button(page, 'Project & goal').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Project goal').fill('A revised unapproved project goal')
  await holdWrite(page)
  try {
    await button(page, 'Save changes').click()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible({ timeout: 1000 })
    await expect(dialog).toHaveAttribute('aria-busy', 'true')
  } finally {
    await page.evaluate(() => Reflect.get(window, 'releaseWrite')())
  }
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Include Project & goal' })).not.toBeChecked()
  await button(page, 'Preview brief').click()
  await expect(dialog.getByLabel('Outgoing Markdown')).not.toHaveValue(/revised unapproved/)
})

test('the visible draft cannot reset while a download checks for newer edits', async ({ page }) => {
  await openExample(page)
  await button(page, 'Portability report').click()
  await page.getByRole('checkbox', { name: 'Include Instructions' }).check()
  await button(page, 'Preview brief').click()
  const preview = page.getByLabel('Outgoing Markdown')
  const edited = 'Only this version should leave the browser.'
  await preview.fill(edited)
  await holdWrite(page)
  const download = page.waitForEvent('download')
  try {
    await button(page, 'Download Markdown').click()
    await expect(preview).not.toBeEditable()
    await expect(button(page, 'Reset edits')).toBeDisabled()
    await expect(page.getByRole('dialog').getByLabel('Destination')).toBeDisabled()
  } finally {
    await page.evaluate(() => Reflect.get(window, 'releaseWrite')())
  }
  expect(await readFile(await (await download).path(), 'utf8')).toBe(edited)
  await expect(preview).toHaveValue(edited)
  await expect(button(page, 'Reset edits')).toBeEnabled()
})

for (const step of ['preview', 'copy', 'download', 'open backup', 'save backup'] as const) {
  test(`a superseding edit in a second tab blocks stale ${step}`, async ({ page, context }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            Reflect.set(window, 'didCopy', true)
          },
        },
      })
    })
    let downloaded = false
    page.on('download', () => {
      downloaded = true
    })
    await openExample(page)
    await button(page, 'Portability report').click()
    await page.getByRole('checkbox', { name: 'Include Current decision' }).check()
    if (step === 'save backup') await button(page, 'Back up workspace').click()
    if (step === 'copy' || step === 'download') {
      await button(page, 'Preview brief').click()
      await expect(page.getByLabel('Outgoing Markdown')).toHaveValue(/SQLite/)
    }
    const other = await context.newPage()
    await other.goto(page.url())
    await button(other, 'Add decision').click()
    await other
      .getByRole('textbox', { name: 'Decision' })
      .fill('Use an in-memory prototype instead.')
    await other.getByLabel('Replaces an earlier decision').selectOption({ index: 1 })
    await button(other, 'Save changes').click()
    await expect(other.getByRole('dialog')).toHaveCount(0)
    const action = {
      preview: 'Preview brief',
      copy: 'Copy for ChatGPT',
      download: 'Download Markdown',
      'open backup': 'Back up workspace',
      'save backup': 'Download private backup',
    }
    await button(page, action[step]).click()
    await expect(page.getByRole('dialog')).toContainText('changed in another tab', {
      timeout: 1500,
    })
    expect(downloaded).toBe(false)
    expect(await page.evaluate(() => Reflect.get(window, 'didCopy'))).toBeUndefined()
    await button(page, 'Reload workspace').click()
    await expect(page.getByText('Use an in-memory prototype instead.')).toBeVisible()
    await button(page, 'Continue elsewhere').click()
    await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  })
}

test('a failed clipboard retry clears previous success', async ({ page }) => {
  await page.addInitScript(() => {
    let attempts = 0
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          if (attempts++ > 0) throw new DOMException('Denied')
        },
      },
    })
  })
  await openExample(page)
  await button(page, 'Continue elsewhere').click()
  await page.getByRole('checkbox', { name: 'Include Next task' }).check()
  await button(page, 'Preview brief').click()
  const copied = page.getByText('Copied to clipboard.')
  await button(page, 'Copy for ChatGPT').click()
  await expect(copied).toBeVisible()
  await button(page, 'Copy for ChatGPT').click()
  await expect(page.getByRole('alert')).toContainText('Copy failed')
  await expect(copied).toHaveCount(0, { timeout: 500 })
})

test('editing one field leaves other restored text and approvals intact', async ({ page }) => {
  const snapshot = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  const fields = {
    title: 'Cedar\nTrail',
    goal: '  Count walkers.  ',
    instructions: 'Record\r\nCompare\rFinish',
    state: 'Preserve this blank line.\n',
  }
  Object.assign(snapshot.workspace, fields)
  await page.goto('/')
  await restore(page, JSON.stringify(snapshot))
  await button(page, 'Open restored workspace').click()
  await button(page, 'Continue elsewhere').click()
  const approval = page.getByRole('checkbox', { name: 'Include Instructions' })
  await approval.check()
  await button(page, 'Next task').click()
  await page.getByRole('dialog').getByLabel('Next task').fill('Run the offline test.')
  await button(page, 'Save changes').click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  const next = (await backup(page)).snapshot.workspace
  expect(next).toMatchObject({ ...fields, nextTask: 'Run the offline test.' })
  await expect(approval).toBeChecked()

  // Move a line from the title into the goal. The visible combined text
  // stays identical, but the Markdown heading changes.
  await button(page, 'Project & goal').click()
  await page.getByLabel('Project goal').fill('Count walkers.')
  await button(page, 'Save changes').click()
  const project = page.getByRole('checkbox', { name: 'Include Project & goal' })
  await project.check()
  await button(page, 'Project & goal').click()
  await page.getByLabel('Workspace name').fill('Cedar')
  await page.getByLabel('Project goal').fill('Trail\nCount walkers.')
  await button(page, 'Save changes').click()
  await expect(project).not.toBeChecked()
  await expect(approval).toBeChecked()
})

test('changing links and setup instructions preserves untouched archived text', async ({
  page,
}) => {
  const snapshot = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  const original = '  First line\r\n    Second line\r\n'
  const w = snapshot.workspace
  w.decisions[0].supersededBy = null
  w.decisions[0].text = original
  w.notes[0].text = original
  w.gaps[0].text = original
  w.dependencies[0].name = 'Trail\r\nclock'
  await page.goto('/')
  await restore(page, JSON.stringify(snapshot))
  await button(page, 'Open restored workspace').click()
  const save = async () => {
    await button(page, 'Save changes').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page
    .getByRole('article')
    .filter({ hasText: 'First line' })
    .getByRole('button', { name: 'Edit decision' })
    .click()
  await page.getByLabel('Superseded by').selectOption({ index: 1 })
  await save()
  await page.getByRole('button', { name: /Known gap/ }).click()
  await page.getByLabel('Related missing file').selectOption({ index: 0 })
  await save()
  await page.getByRole('button', { name: /Private note 1/ }).click()
  await save()
  await page.getByRole('button', { name: /Manual setup required/ }).click()
  await page.getByLabel('Setup instructions').fill('Recheck local time.')
  await save()
  const result = (await backup(page)).snapshot.workspace
  expect(result.decisions[0]).toEqual({ ...w.decisions[0], supersededBy: w.decisions[1].id })
  expect(result.gaps[0]).toEqual({ ...w.gaps[0], documentId: null })
  expect(result.notes).toEqual(w.notes)
  expect(result.dependencies[0]).toEqual({
    ...w.dependencies[0],
    instructions: 'Recheck local time.',
  })
})

test('decision and gap choices preserve distinct opaque IDs across a form submission', async ({
  page,
}) => {
  const snapshot = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  const w = snapshot.workspace
  // These two strings collide if their IDs pass through FormData.
  const first = 'id-\uD800'
  const second = 'id-\uFFFD'
  w.decisions = [
    { id: first, text: 'Old location', source: null, supersededBy: null },
    { id: second, text: 'Other rule', source: null, supersededBy: null },
  ]
  w.conversations[0].chat_messages[2].attachments.push({ file_name: 'second.csv' })
  const file = w.documents[1]
  file.id = first
  w.documents.push({
    ...file,
    id: second,
    name: 'second.csv',
    extractedText: '',
    reference: { ...file.reference, index: 1 },
  })
  w.gaps = []
  await page.goto('/')
  await restore(page, JSON.stringify(snapshot))
  await button(page, 'Open restored workspace').click()
  await button(page, 'Continue elsewhere').click()
  await page
    .getByRole('row', { name: /Old location/ })
    .getByRole('checkbox')
    .check()
  await button(page, 'Overview').click()
  await button(page, 'Add decision').click()
  await page.getByRole('textbox', { name: 'Decision' }).fill('New location')
  await page.getByLabel('Replaces an earlier decision').selectOption({ index: 1 })
  await button(page, 'Save changes').click()
  await button(page, 'Add gap').click()
  await page.getByLabel('Known gap').fill('Use sample waypoints.')
  await page.getByLabel('Related missing file').selectOption({ index: 1 })
  await button(page, 'Save changes').click()
  const saved = (await backup(page)).snapshot.workspace
  expect.soft(saved.gaps[0]?.documentId === first).toBe(true)
  expect.soft(saved.decisions[0]?.supersededBy).toBe(saved.decisions[2]?.id)
  expect.soft(saved.decisions[1]?.supersededBy).toBeNull()
  await button(page, 'Continue elsewhere').click()
  await expect(button(page, 'Preview brief')).toBeDisabled()
})

test('line endings and isolated surrogates agree across preview, clipboard and file', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => Reflect.set(window, 'sentText', text) },
    })
  })
  const snapshot = JSON.parse(await readFile('fixtures/valid-v1.json', 'utf8'))
  snapshot.workspace.instructions = 'Record\r\nCompare\rFinish 🪴\uD800'
  const original = 'Line one\r\nLine two'
  snapshot.workspace.conversations[0].chat_messages[0].text = original
  await page.goto('/')
  await restore(page, JSON.stringify(snapshot))
  await button(page, 'Open restored workspace').click()
  await button(page, 'Continue elsewhere').click()
  await page.getByRole('checkbox', { name: 'Include Instructions' }).check()
  await button(page, 'Select a specific excerpt').click()
  await page.getByLabel('Message text').press('ControlOrMeta+a')
  await button(page, 'Include selected excerpt').click()
  await button(page, 'Preview brief').click()
  const preview = await page.getByLabel('Outgoing Markdown').inputValue()
  expect(preview).toBe(
    '**Rule** — Record\nCompare\nFinish 🪴\uFFFD\n\n**Conversation excerpt** — Line one\nLine two',
  )
  await button(page, 'Copy for ChatGPT').click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Copied')
  expect(await page.evaluate(() => Reflect.get(window, 'sentText'))).toBe(preview)
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download Markdown').click(),
  ])
  expect(await readFile(await file.path(), 'utf8')).toBe(preview)
  await page.keyboard.press('Escape')
  expect((await backup(page)).snapshot.workspace).toEqual(snapshot.workspace)
})
