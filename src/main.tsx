import './app/schema-runtime'
import './app/theme'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { RouterProvider } from 'react-router-dom'
import { router } from './app/router'

registerSW({ onOfflineReady() { window.dispatchEvent(new Event('forma-offline-ready')) } })
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterProvider router={router}/>
  </React.StrictMode>,
)
