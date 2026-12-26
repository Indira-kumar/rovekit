import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:4187'
export default defineConfig({
  testDir: './tests/e2e',
  reporter: 'list',
  forbidOnly: true,
  workers: 2,
  timeout: 35_000,
  use: {
    baseURL: origin,
    browserName: 'chromium',
    serviceWorkers: 'block',
    screenshot: 'off',
    trace: 'off',
    video: 'off',
    locale: 'en-US',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4187 --strictPort --bypass-lock',
    url: origin,
    reuseExistingServer: false,
  },
})
