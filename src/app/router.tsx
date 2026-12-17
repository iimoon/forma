import { createBrowserRouter, replace } from 'react-router-dom'
import { RootLayout, AppShell, RouteError, NotFound, RouteLoading } from './Shell'

export const router = createBrowserRouter([{
  element: <RootLayout/>, errorElement: <RouteError/>, HydrateFallback: RouteLoading,
  children: [
    { index: true, lazy: () => import('../features/landing/LandingPage') },
    { path: 'help', lazy: () => import('../features/landing/GuidePage').then(module => ({Component: module.HelpPage})) },
    { path: 'privacy', lazy: () => import('../features/landing/GuidePage').then(module => ({Component: module.PrivacyPage})) },
    // A non-lazy inner boundary catches failed chunks without replacing the shell.
    { path: 'app', element: <AppShell/>, children: [{errorElement:<RouteError embedded/>,children:[
      { index: true, lazy: () => import('../features/dashboard/DashboardPage') },
      { path: 'contacts', lazy: () => import('../features/editor/ContactsPage') },
      { path: 'backup', lazy: () => import('../features/backup/BackupPage') },
      { path: 'invoices', lazy: () => import('../features/editor/InvoiceLibraryPage') },
      { path: 'invoices/:id', lazy: () => import('../features/editor/IssuedInvoicePage') },
      { path: 'templates', lazy: () => import('../features/templates/TemplatesPage') },
      { path: 'templates/new', lazy: () => import('../features/studio/StudioPage') },
      { path: 'templates/:id/edit', lazy: () => import('../features/studio/StudioPage') },
      { path: 'invoices/new', lazy: () => import('../features/editor/InvoiceEditorPage') },
      { path: 'sample-editor', lazy: () => import('../features/editor/EditorPage') },
      { path: 'drafts/new', loader: () => replace('/app/invoices/new') },
      { path: 'invoices/:id/edit', lazy: () => import('../features/editor/InvoiceEditorPage') },
    ]}] },
    { path: '*', element: <NotFound/> },
  ],
}])
