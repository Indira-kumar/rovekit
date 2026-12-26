import { AxeBuilder } from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import { button, expect, home, openExample, test } from './browser'

async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  // Report rule IDs and counts only. Raw DOM snippets may contain private text.
  expect(violations.map(({ id, nodes }) => [id, nodes.length])).toEqual([])
}

async function tabTo(page: Page, target: Locator, reverse = false) {
  await expect(target).toBeVisible()
  // On macOS WebKit uses Option+Tab to include links and buttons.
  const allControls =
    process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
  const key = (allControls ? 'Alt+' : '') + (reverse ? 'Shift+Tab' : 'Tab')
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      const visible = await target.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        const top = document.elementFromPoint(
          bounds.x + bounds.width / 2,
          bounds.y + bounds.height / 2,
        )
        return !!top && element.contains(top)
      })
      expect(visible, 'A focused control must not be covered by sticky navigation').toBe(true)
      return
    }
    await page.keyboard.press(key)
  }
  throw new Error('Could not reach a primary control with the keyboard')
}

test('keyboard users can inspect a decision, review a brief and recover after clipboard denial', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new DOMException('Denied', 'NotAllowedError')
        },
      },
    })
  })
  await page.goto('/')
  const enter = () => page.keyboard.press('Enter')
  const escape = () => page.keyboard.press('Escape')
  await tabTo(page, button(page, 'Try an example'))
  await enter()
  const source = button(page, 'View source')
  await tabTo(page, source)
  await enter()
  await expect(page.getByRole('dialog', { name: 'Decision source' })).toBeVisible()
  await escape()
  await expect(source).toBeFocused()
  await tabTo(page, button(page, 'Continue elsewhere'), true)
  await enter()
  await expect(page.getByRole('heading', { name: 'Portability report' })).toBeFocused()
  const next = page.getByRole('checkbox', { name: 'Include Next task' })
  await tabTo(page, next)
  await page.keyboard.press('Space')
  await expect(next).toBeChecked()
  const preview = button(page, 'Preview brief')
  await tabTo(page, preview, true)
  await enter()
  const outgoing = page.getByRole('dialog').getByLabel('Outgoing Markdown')
  await tabTo(page, outgoing)
  await tabTo(page, button(page, 'Copy for ChatGPT'))
  await enter()
  await expect(page.getByRole('alert')).toContainText('Copy failed')
  await expect(outgoing).toBeFocused()
  expect(
    await outgoing.evaluate(
      (area: HTMLTextAreaElement) =>
        area.selectionStart === 0 && area.selectionEnd === area.value.length,
    ),
  ).toBe(true)
  await escape()
  await expect(preview).toBeFocused()
  await tabTo(page, button(page, 'Back up workspace'), true)
  await enter()
  await tabTo(page, button(page, 'Download private backup'))
  const [file] = await Promise.all([page.waitForEvent('download'), enter()])
  expect(await file.failure()).toBeNull()
})

test('workspace links restore focus without briefly revealing the library', async ({ page }) => {
  await openExample(page)
  await home(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.getByRole('button', { name: /^Open Orchard/ }).click()
  const heading = page.getByRole('heading', { level: 1, name: 'Orchard' })
  await expect(heading).toBeFocused()
  await page.addInitScript(() => {
    const library = new MutationObserver(() => {
      if (document.querySelector('.library')) Reflect.set(window, 'librarySeen', true)
    })
    library.observe(document, { childList: true, subtree: true })
  })
  await page.reload()
  await expect(heading).toBeFocused()
  expect(await page.evaluate(() => Reflect.get(window, 'librarySeen'))).toBeUndefined()
})

test('the main screens pass automated accessibility checks', async ({ page }) => {
  // Multiple axe scans share this test's budget. Respect the runner's timeout.
  test.slow()
  await page.goto('/')
  await button(page, 'New workspace').waitFor()
  await audit(page)
  await button(page, 'New workspace').click()
  await audit(page)
  await page.keyboard.press('Escape')
  await button(page, 'Try an example').click()
  await button(page, 'Overview').waitFor()
  await audit(page)
  await button(page, 'Edit context').click()
  await audit(page)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Conversations 2/ }).click()
  await audit(page)
  await button(page, 'Continue elsewhere').click()
  await audit(page)
  await button(page, 'Review a text excerpt').click()
  await audit(page)
  await page.keyboard.press('Escape')
  await page.getByRole('checkbox', { name: 'Include Next task' }).check()
  await button(page, 'Preview brief').click()
  await audit(page)
  await page.keyboard.press('Escape')
  await button(page, 'Back up workspace').click()
  await audit(page)
  await page.keyboard.press('Escape')
  await home(page)
  await audit(page)
})

test('narrow screens reflow without hiding long titles, context or report controls', async ({
  page,
}) => {
  const fit = async () => {
    for (const width of [320, 390, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 790 })
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= window.innerWidth &&
            [...document.querySelectorAll('dialog')].every(
              (el) => el.scrollWidth <= el.clientWidth,
            ),
        ),
        `Expected content to fit at ${width}px`,
      ).toBe(true)
    }
  }
  await openExample(page)
  await button(page, 'Edit context').click()
  const long = 'Leaf'.repeat(60)
  await page.getByLabel('Workspace name').fill(long)
  await page.getByLabel('Instructions').fill(long)
  await fit()
  await button(page, 'Save changes').click()
  await page.getByRole('heading', { level: 1, name: long }).waitFor()
  await fit()
  await button(page, 'Continue elsewhere').click()
  await fit()
  await page.getByRole('checkbox', { name: 'Include Instructions' }).check()
  await button(page, 'Preview brief').click()
  await fit()
  await page.keyboard.press('Escape')
  await home(page)
  await fit()
})
