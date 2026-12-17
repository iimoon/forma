import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight,Check,Folder,HardDrive,Layers,Move,Play,SlidersHorizontal,Type,WifiOff} from 'lucide-react'
import {Brand} from '../../app/Shell'
import {ThemeToggle} from '../../app/theme'
import {Button} from '../../components/ui/button'
import {ProductDemo,Paper,Workflow} from './ProductDemo'
import {PublicFooter} from './PublicFooter'
import './landing.css'

export function Component(){
 const [playRequest,setPlayRequest]=useState(0)
 return <div className="landing-page landing-redesign">
  <header className="public-header"><Brand/><nav aria-label="Main navigation"><a href="#templates">Templates</a><a href="#features">Features</a><a href="#privacy">Privacy</a></nav><div className="public-header-actions"><ThemeToggle/><Button asChild><Link to="/app">Open Forma<ArrowUpRight size={16} aria-hidden="true"/></Link></Button></div></header>
  <main id="route-content" tabIndex={-1}>
   <section className="public-hero" aria-labelledby="public-title"><p className="independence-line">Designed for independence</p><h1 id="public-title">Invoicing, without<br/>the <em>constraints.</em></h1><p className="public-lead">An invoice designer that lets you move things around, make them yours, and keep your business to yourself.</p><div className="public-hero-actions"><Button size="lg" asChild><Link to="/app">Start designing<ArrowUpRight size={18} aria-hidden="true"/></Link></Button><a className="public-action-link" href="#demo" onClick={()=>setPlayRequest(value=>value+1)}>See it in action<Play size={17} aria-hidden="true"/></a></div><p className="public-microcopy">No account. No subscription. Not even an email address.</p></section>
   <ProductDemo playRequest={playRequest}/>
   <div className="public-principles"><span><Check size={19} aria-hidden="true"/>Privacy first</span><span><WifiOff size={19} aria-hidden="true"/>Works offline</span><span><SlidersHorizontal size={19} aria-hidden="true"/>Fully customizable</span></div><p className="public-cache-note">An uncached first visit needs a connection. Once cached, Forma works offline.</p>
   <section className="public-customization" id="features" aria-labelledby="customization-title"><header><h2 id="customization-title">Make it unmistakably <em>yours.</em></h2><p>Itâ€™s your work. Why should your invoices look like everyone elseâ€™s?</p></header>
    <div className="public-features"><article className="freedom-feature"><div className="freedom-visual" aria-hidden="true"><div className="freedom-toolbar"><Move size={18}/><Type size={18}/><Layers size={18}/></div><div className="freedom-paper"><Paper kind="atelier" selected/></div><span className="freedom-note">A little room to make it yours.</span></div><h3>A little to the left.<br/>Or wherever, really.</h3><p>Move things around. Change the type. Add a logo, a signature, or a shape just because it looks good.</p></article>
    <article className="templates-feature" id="templates"><div className="template-fan" role="img" aria-label="Editable Forma invoice examples"><div><Paper kind="editorial"/></div><div><Paper kind="atelier"/></div><div><Paper kind="retainer"/></div></div><h3>A head start,<br/>if you want one.</h3><p>Pick a template, bring your own, or start with a perfectly empty page.</p><Link className="public-action-link" to="/app/templates">Explore the templates<ArrowUpRight size={16} aria-hidden="true"/></Link><small>Curated templates, a separate Blank option, and local .invtheme imports.</small></article></div>
   </section>
   <Workflow/>
   <section className="public-privacy" id="privacy" aria-labelledby="privacy-title"><div><h2 id="privacy-title">Your business<br/>is your <em>business.</em></h2><p>Client names, payment details, unfinished invoices. None of that needs to live on someone elseâ€™s server. Forma keeps your work in your browser, on your device.</p><ul><li><Check size={17} aria-hidden="true"/>Local invoices and templates</li><li><Check size={17} aria-hidden="true"/>Backup files you can restore</li><li><Check size={17} aria-hidden="true"/>Portable themes and PDF exports</li></ul><p className="privacy-backup-note">Keep a spare copy. Future you might appreciate it.</p><p className="privacy-caution">Clearing browser storage can remove saved work. Export a backup somewhere safe.</p><Link className="text-link" to="/app/backup">Backup & storage<ArrowUpRight size={14} aria-hidden="true"/></Link></div><div className="local-workspace"><div className="workspace-paper-back"/><div className="workspace-paper"><div className="local-workspace-title"><HardDrive size={21} aria-hidden="true"/><strong>On this device</strong></div><p>Your local workspace</p><div><Folder size={20} aria-hidden="true"/><span>Invoices</span><span>Yours.</span></div><div><Folder size={20} aria-hidden="true"/><span>Templates</span><span>Your way.</span></div><div><Folder size={20} aria-hidden="true"/><span>Backups</span><span>Your copy.</span></div><small>A view of how Forma stores work.<br/>No customer data is shown here.</small></div></div></section>
   <section className="public-close" aria-labelledby="closing-title"><div><Brand/><h2 id="closing-title">Good work deserves<br/>good paperwork.</h2><p>No account. Works offline after caching.<br/>Your work stays yours.</p><Button size="lg" asChild><Link to="/app">Open Forma<ArrowUpRight size={17} aria-hidden="true"/></Link></Button></div><div className="closing-paper" aria-hidden="true"><Paper kind="retainer"/></div></section>
  </main>
  <PublicFooter/>
 </div>
}
