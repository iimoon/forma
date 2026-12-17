import { defineConfig } from '@playwright/test'
import base from './playwright.config'
export default defineConfig({ ...base, testDir: './tests',
  testMatch: [/production\.spec\.ts$/, /resources\.spec\.ts$/, /template-interchange\.spec\.ts$/, /business-invoicing\.spec\.ts$/, /workspace-backup\.spec\.ts$/],
  outputDir: 'artifacts/milestone-7/deployment-results',
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({ name: browserName, use: { browserName: browserName as 'chromium' | 'firefox' | 'webkit' } })),
  use: { ...base.use, baseURL: 'http://127.0.0.1:4177' },
  webServer: { command: 'node scripts/serve-production.mjs 4177', port: 4177, reuseExistingServer: false },
})
