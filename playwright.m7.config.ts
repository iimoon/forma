import { defineConfig } from '@playwright/test'
import base from './playwright.config'
export default defineConfig({ ...base, outputDir: 'artifacts/milestone-7/browser-results',
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({ name: browserName, use: { browserName: browserName as 'chromium' | 'firefox' | 'webkit' } })),
  testMatch: [/pwa\.spec\.ts$/, /workspace-backup\.spec\.ts$/, /release-ux\.spec\.ts$/],
})
