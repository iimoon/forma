import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests/e2e', timeout: 60000, workers: 1,
  // Existing regression fixtures represent returning editors. First-use tests
  // explicitly override this preference-only state with empty storage.
  use: { storageState:{cookies:[],origins:['http://127.0.0.1:4173','http://localhost:4193'].map(origin=>({origin,localStorage:[{name:'forma:onboarding:design:v1',value:'{"version":1,"status":"completed"}'}]}))}, baseURL: 'http://127.0.0.1:4173', viewport: { width: 1440, height: 1000 }, trace: 'retain-on-failure', serviceWorkers: 'allow' },
  webServer: { command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort', port: 4173, reuseExistingServer: !process.env.CI },
})
