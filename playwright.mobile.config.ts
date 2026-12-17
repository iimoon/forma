import {defineConfig} from '@playwright/test'
import base from './playwright.config'

// CDP multi-contact ownership probes run in Chromium through the base config.
// Portable workflows cover rendering, touch taps, hybrid pointer movement and focus.
// Native multi-contact motion still needs Chromium CDP and physical-device checks.
export default defineConfig({...base,
  timeout:90000,
  outputDir:'artifacts/milestone-7/mobile-implementation/crossbrowser-results',
  testMatch:/mobile-design\.spec\.ts$/,
  grep:/mobile canvas workspace|phone invoice and text/,
  use:{...base.use,actionTimeout:15000,navigationTimeout:30000},
  projects:[{name:'firefox',use:{browserName:'firefox'}},{name:'webkit',use:{browserName:'webkit'}}],
})
