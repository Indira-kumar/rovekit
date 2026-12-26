import { readFile } from 'node:fs/promises'
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test'
import type { Snapshot } from '../../src/core/model'

export { expect }

export const test = base.extend<{ guardNetwork: (context: BrowserContext) => Promise<void> }>({
  guardNetwork: [
    async ({ context, baseURL }, use) => {
      let outbound = 0
      let errors = 0
      let policyViolations = 0
      const watch = async (profile: BrowserContext) => {
        await profile.route('**/*', async (route) => {
          if (new URL(route.request().url()).origin === baseURL) return route.continue()
          outbound++
          return route.abort()
        })
        await profile.routeWebSocket('**/*', (socket) => {
          outbound++
          void socket.close()
        })
        await profile.exposeBinding('policyViolation', () => {
          policyViolations++
        })
        await profile.addInitScript(() => {
          window.addEventListener('securitypolicyviolation', () => {
            void (
              window as Window & typeof globalThis & { policyViolation: () => Promise<void> }
            ).policyViolation()
          })
        })
        profile.on('weberror', () => {
          errors++
        })
        profile.on('console', (msg) => {
          if (msg.type() === 'error' || msg.type() === 'warning') errors++
        })
      }
      await watch(context)
      await use(watch)
      expect({ outbound, errors, policyViolations }).toEqual({
        outbound: 0,
        errors: 0,
        policyViolations: 0,
      })
    },
    { auto: true },
  ],
})

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

export async function openExample(page: Page) {
  await page.goto('/')
  await button(page, 'Try an example').click()
  await expect(page.getByRole('heading', { name: 'Orchard', level: 1 })).toBeVisible()
}

export async function backup(page: Page) {
  await button(page, 'Back up workspace').click()
  await expect(page.getByRole('dialog')).toContainText('Private and unencrypted')
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download private backup').click(),
  ])
  expect(file.suggestedFilename()).toMatch(/\.rovekit\.json$/)
  const json = await readFile(await file.path(), 'utf8')
  return { json, snapshot: JSON.parse(json) as Snapshot }
}

export async function restore(page: Page, json: string) {
  await button(page, 'Restore backup').click()
  await page.getByLabel('Choose backup').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(json),
  })
  await button(page, 'Restore as new workspace').click()
  await expect(page.getByRole('dialog', { name: 'Workspace restored' })).toBeVisible()
}

export async function dataStored(page: Page) {
  const storage = await page.context().storageState({ indexedDB: true })
  return JSON.stringify(storage)
}

export async function home(page: Page) {
  await page.getByRole('link', { name: 'Workspaces', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Workspaces', exact: true })).toBeVisible()
}
