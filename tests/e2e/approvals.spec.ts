import type { Page } from '@playwright/test'
import { button, expect, openExample, test } from './browser'

async function holdWrite(page: Page) {
  // Queue a competing write transaction and release it explicitly. This exercises
  // the real async interval between confirming an edit and committing it.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('rovekit')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('entries', 'readwrite')
          const store = tx.objectStore('entries')
          let hold = true
          Reflect.set(window, 'releaseWrite', () => {
            hold = false
          })
          const keepAlive = () => {
            if (hold) store.get('waiting').onsuccess = keepAlive
          }
          keepAlive()
          tx.oncomplete = () => db.close()
          resolve()
        }
      }),
  )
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
