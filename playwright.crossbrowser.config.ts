import {defineConfig} from '@playwright/test'
import base from './playwright.config'
// Test binaries live in workspace artifacts; no application dependency is added.
export default defineConfig({...base,outputDir:'artifacts/milestone-3f/crossbrowser-results',timeout:90000,projects:[
 {name:'firefox',use:{browserName:'firefox'}},
 {name:'webkit',use:{browserName:'webkit'}},
],testMatch:[/loading\.spec\.ts/,/creative-tools\.spec\.ts/,/freeform-invoice\.spec\.ts/,/resources\.spec\.ts/,/invoice-modes\.spec\.ts/,/colors\.spec\.ts/,/storage\.spec\.ts/,/editor-performance\.spec\.ts/,/template-(interchange|library)\.spec\.ts/,/business-invoicing\.spec\.ts/,/financial-editor\.spec\.ts/,/invoice-library\.spec\.ts/,/workspace-backup\.spec\.ts/]})
