import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir:'./tests/dev', timeout:60000, workers:1,
  use:{baseURL:'http://127.0.0.1:4196',viewport:{width:390,height:844},serviceWorkers:'block',trace:'retain-on-failure'},
  webServer:{command:'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4196 --strictPort',url:'http://127.0.0.1:4196',reuseExistingServer:false},
})
