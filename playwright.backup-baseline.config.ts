import { defineConfig } from '@playwright/test'

const port = Number(process.env.FORMA_FENCE_TEST_PORT ?? 4186)

export default defineConfig({
  testDir: './tests/compatibility',
  timeout: 90000,
  workers: 1,
  outputDir: 'artifacts/milestone-6/fence-results',
  use: { baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure' },
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({ name: browserName, use: { browserName: browserName as 'chromium' | 'firefox' | 'webkit' } })),
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --outDir artifacts/milestone-6/baseline/dist --host 127.0.0.1 --port ${port} --strictPort`,
    port,
  },
})
