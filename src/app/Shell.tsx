import {LoadingState} from '../components/LoadingState'
import {ThemeToggle} from './theme'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigation } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, FileText, HardDrive, LayoutGrid, Menu, PanelTop, PenTool, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Button } from '../components/ui/button'
import { Badge } from '../components/ui/badge'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger, SheetClose } from '../components/ui/sheet'
import { useSidebarPreference } from './use-sidebar-preference'

const navigation = [
  { to: '/app', label: 'Workspace', icon: LayoutGrid, end: true },
  { to: '/app/invoices/new', label: 'New invoice', icon: FileText, end: true },
  { to: '/app/invoices', label: 'Invoices', icon: FileText, end: true },
  { to: '/app/templates', label: 'Templates', icon: PanelTop, end: false },
  { to: '/app/sample-editor', label: 'Sample editor', icon: PenTool, end: false },
  { to: '/app/backup', label: 'Backup & storage', icon: HardDrive, end: true },
]

export function Brand({ onClick, compact = false }: { onClick?: () => void; compact?: boolean }) {
  return <Link to="/" className="brand" aria-label="Forma home" onClick={onClick}>{compact ? 'f' : 'forma'}<span className="brand-period">.</span></Link>
}

export function MobileNavigation() {
  const [open, setOpen] = useState(false)
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button variant="ghost" size="icon" className="mobile-menu-button" aria-label="Open navigation"><Menu size={21} aria-hidden="true"/></Button></SheetTrigger>
    <SheetContent>
      <Brand onClick={() => setOpen(false)}/>
      <SheetTitle className="sheet-title">A space for your work</SheetTitle>
      <SheetDescription className="sheet-description">Find your way around Forma.</SheetDescription>
      <nav aria-label="Mobile navigation" className="sheet-navigation">
        <SheetClose asChild><NavLink to="/" end>Home<ArrowUpRight size={17} aria-hidden="true"/></NavLink></SheetClose>
        {navigation.map(item => <SheetClose key={item.to} asChild><NavLink to={item.to} end={item.end} aria-describedby={item.to === '/app/sample-editor' ? 'mobile-session-note' : undefined}><span><item.icon size={17} aria-hidden="true"/>{item.label}</span><ArrowUpRight size={17} aria-hidden="true"/></NavLink></SheetClose>)}
      </nav>
      <p className="sheet-note" id="mobile-session-note">Sample data only. Changes aren’t saved and reset when you leave or reload.</p>
    </SheetContent>
  </Sheet>
}

export function RootLayout() {
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)
  const navigationState = useNavigation()
  useEffect(() => {
    const titles: Record<string, string> = { '/': 'Considered invoices', '/help': 'Help', '/privacy': 'Privacy & local data', '/app': 'Workspace', '/app/templates': 'Templates', '/app/contacts': 'Business profiles & clients', '/app/invoices': 'Invoices', '/app/backup': 'Backup & storage' }
    const realEditor = pathname === '/app/invoices/new' || pathname === '/app/drafts/new' || /^\/app\/invoices\/[^/]+\/edit$/.test(pathname)
    document.title = `${pathname.startsWith('/app/templates/') ? 'Template Studio' : realEditor ? 'Invoice editor' : /^\/app\/invoices\/[^/]+$/.test(pathname) ? 'Archived invoice' : pathname === '/app/sample-editor' ? 'Sample editor' : titles[pathname] ?? 'Page not found'} · Forma`
    if (previousPath.current !== pathname) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      document.getElementById('route-content')?.focus({ preventScroll: true })
    }
    previousPath.current = pathname
  }, [pathname])
  return <>
    <a className="skip-link" href="#route-content">Skip to content</a>
    {navigationState.state !== 'idle' && <div className="route-pending"><LoadingState key={navigationState.location?.key} kind="notice" label={`Opening ${navigation.find(item=>item.end?item.to===navigationState.location?.pathname:navigationState.location?.pathname.startsWith(item.to))?.label??'page'}…`}/></div>}
    <Outlet/>
    {!pathname.startsWith('/app')&&!['/','/help','/privacy'].includes(pathname)&&<div className="site-theme-toggle"><ThemeToggle/></div>}
  </>
}

export function AppShell() {
  const { pathname } = useLocation()
  const content=useRef<HTMLElement>(null),previous=useRef(pathname)
  useEffect(()=>{if(previous.current===pathname)return;previous.current=pathname;if(matchMedia('(prefers-reduced-motion: reduce)').matches||content.current?.querySelector('[data-page-transition]'))return;const animation=content.current?.animate([{opacity:.94},{opacity:1}],{duration:150,easing:'cubic-bezier(.2,.8,.2,1)'});return()=>animation?.cancel()},[pathname])
  const { collapsed, setCollapsed } = useSidebarPreference()
  const [hintDismissed, setHintDismissed] = useState(false)
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [workspaceChanged, setWorkspaceChanged] = useState(false)
  useEffect(() => {
    let mounted = true
    let stop: (() => void) | undefined
    void import('../services/persistence/workspace-session').then(async session => {
      await session.workspaceSession().catch(() => undefined)
      if (mounted) stop = session.observeWorkspaceActivation(() => setWorkspaceChanged(true))
    }).finally(() => { if (mounted) setWorkspaceReady(true) })
    return () => { mounted = false; stop?.() }
  }, [])
  const realEditor = pathname === '/app/invoices/new' || pathname === '/app/drafts/new' || /^\/app\/invoices\/[^/]+\/edit$/.test(pathname)
  const studio = pathname.startsWith('/app/templates/')
  const editor = studio || realEditor || pathname === '/app/invoices/new' || pathname === '/app/sample-editor'
  const title = studio ? 'Template Studio' : realEditor ? 'Invoice editor' : editor ? 'Sample editor' : pathname === '/app/templates' ? 'Templates' : pathname === '/app/backup' ? 'Backup & storage' : pathname === '/app/contacts' ? 'Business profiles & clients' : pathname.startsWith('/app/invoices/') ? 'Archived invoice' : pathname === '/app/invoices' ? 'Invoices' : 'Workspace'
  return <div className="forma-shell" data-sidebar={collapsed ? 'collapsed' : 'expanded'} data-hint-dismissed={hintDismissed} onKeyDown={event => { if (event.key === 'Escape') setHintDismissed(true) }}>
    <aside className="shell-sidebar" aria-label="Workspace navigation" onFocusCapture={() => setHintDismissed(false)}>
      <Brand compact={collapsed}/>
      <div className="sidebar-section-label">YOUR STUDIO</div>
      <nav id="desktop-navigation" aria-label="Primary navigation" className="primary-navigation">
        {navigation.map((item, index) => {
          const active = item.to === '/app/invoices/new' ? realEditor : item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)
          const description = [collapsed ? `sidebar-hint-${index}` : '', item.to === '/app/sample-editor' ? 'sidebar-session-note' : ''].filter(Boolean).join(' ') || undefined
          return <Link key={item.to} to={item.to} aria-label={item.label} aria-current={active ? pathname === item.to ? 'page' : 'location' : undefined} aria-describedby={description} onPointerEnter={() => setHintDismissed(false)}><item.icon size={18} strokeWidth={1.6} aria-hidden="true"/><span className="sidebar-label">{item.label}</span><span className="sidebar-tooltip" role="tooltip" id={`sidebar-hint-${index}`}>{item.label}</span></Link>
        })}
      </nav>
      <div className="sidebar-bottom"><span className="sr-only" id="sidebar-session-note">Sample data only. Changes aren’t saved and reset when you leave or reload.</span>
        <Button className="sidebar-toggle" variant="ghost" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} aria-controls="desktop-navigation" aria-describedby={collapsed ? 'sidebar-toggle-hint' : undefined} onPointerEnter={() => setHintDismissed(false)} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen size={18} aria-hidden="true"/> : <PanelLeftClose size={18} aria-hidden="true"/>}<span className="sidebar-label">Collapse sidebar</span><span className="sidebar-tooltip" role="tooltip" id="sidebar-toggle-hint">Expand sidebar</span></Button>
        <Link className="back-home" to="/" aria-label="Back to Forma" aria-describedby={collapsed ? 'sidebar-home-hint' : undefined} onPointerEnter={() => setHintDismissed(false)}><ArrowLeft size={14} aria-hidden="true"/><span className="sidebar-label">Back to Forma</span><span className="sidebar-tooltip" role="tooltip" id="sidebar-home-hint">Back to Forma</span></Link>
      </div>
    </aside>
    <div className="shell-body">
      <header className="shell-header">
        <div className="shell-header-location"><MobileNavigation/><span className="desktop-header-label">YOUR STUDIO<span className="breadcrumb-separator">/</span></span><span>{title}</span></div>
        <div className="shell-header-meta"><ThemeToggle/><Badge><span className="status-point"/>{realEditor ? 'Local draft' : studio || pathname === '/app/templates' || pathname === '/app/sample-editor' ? 'Design preview' : 'Local workspace'}</Badge><span className="shell-edition">FORMA / 01</span></div>
      </header>
      <main ref={content} id="route-content" tabIndex={-1} className={editor ? 'shell-content editor-content' : 'shell-content'}>
        {workspaceChanged && <div className="workspace-page" role="alert"><p>The workspace was restored in another tab. Preserve any unsaved edits before reloading.</p><Button onClick={() => location.reload()}>Reload workspace</Button></div>}
        {workspaceReady ? <Outlet/> : <LoadingState kind={studio?'design':realEditor?'invoice':'list'} label="Opening local workspace…"/>}
      </main>
      {!editor && <footer className="shell-footer"><span>Made for the work you put your name on.</span><span>Invoices stay on this device.</span><span className="action-row"><Link className="text-link" to="/help">Help</Link><Link className="text-link" to="/privacy">Privacy &amp; local data</Link></span></footer>}
    </div>
  </div>
}

export function RouteLoading() {
  return <main className="startup-screen" id="route-content" tabIndex={-1}><LoadingState kind="startup" label="Opening Forma…" longLabel="Still opening Forma. Reload to try again."/></main>
}

export function RouteError({embedded=false}:{embedded?:boolean}) {
  const Tag=embedded?'section':'main'
  return <Tag className="route-message" id={embedded?undefined:'route-content'} tabIndex={-1}>
    <h1 className="display-heading">This page couldn’t open.</h1>
    <p role="alert">Try opening this page again, or return to Forma’s home page.</p>
    {!navigator.onLine && <p>You’re offline. If this page hasn’t been cached, connect and try again.</p>}
    <div className="action-row"><Button onClick={() => window.location.reload()}>Try again</Button><Button variant="outline" asChild><a href="/">Back home</a></Button></div>
  </Tag>
}

export function NotFound() {
  return <main className="route-message" id="route-content" tabIndex={-1}>
    <span className="eyebrow-label">PAGE 404</span><h1 className="display-heading">A little off the page.</h1>
    <p>There isn’t a Forma page at this address.</p>
    <Button asChild><Link to="/app">Return to workspace<ArrowUpRight size={16} aria-hidden="true"/></Link></Button>
  </main>
}
