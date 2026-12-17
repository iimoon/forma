import type {ReactNode} from 'react'
import {ArrowLeft,ArrowUpRight} from 'lucide-react'
import {Link} from 'react-router-dom'
import {Brand} from '../../app/Shell'
import {ThemeToggle} from '../../app/theme'
import {Button} from '../../components/ui/button'
import {PublicFooter} from './PublicFooter'
import './landing.css'

type GuideSection={id:string;title:string;body:ReactNode}

const helpSections:GuideSection[]=[
 {id:'getting-started',title:'Your first invoice',body:<>
  <p>Open Forma, choose <strong>New invoice</strong>, pick a design and create a local draft. Add your business, your client, an invoice number, dates and the work you’re billing for. Notes and payment details round things out.</p>
  <p>Want to get a feel for it first? The <Link to="/app/sample-editor">sample editor</Link> uses made-up details. Its changes aren’t saved and reset when you leave or reload. The demonstration on the home page is an illustrative replay.</p>
  <p>Real drafts save automatically on this device. Wait for <strong>Saved locally</strong> before closing the tab. Incomplete details can stay in a draft, but you’ll need to resolve required fields before exporting.</p>
  <Link className="text-link" to="/app/invoices/new">Create an invoice<ArrowUpRight size={14} aria-hidden="true"/></Link>
 </>},
 {id:'details-and-amounts',title:'The details, without the repetition',body:<>
  <p>Save business profiles and clients in <Link to="/app/contacts">Business profiles &amp; clients</Link>, then apply their details to an invoice. Each invoice keeps its own copy. Updating a contact later won’t rewrite earlier work.</p>
  <p>Add line-item descriptions, quantities and prices, then an optional invoice-wide discount and exclusive tax. Forma rounds each line, applies the discount, then calculates tax. You choose the tax label and rate; Forma doesn’t determine your tax obligations.</p>
  <p>Choose USD, EUR, GBP, CAD, AUD, INR, JPY or KWD. JPY uses no decimal places, KWD uses three, and the others use two. Changing currency keeps the numbers you entered; it doesn’t convert them using exchange rates.</p>
 </>},
 {id:'design',title:'Make the page yours',body:<>
  <p><strong>Content</strong> is for the invoice details. <strong>Design</strong> is for their presentation. <strong>Preview</strong> is where you check the finished pages. On mobile, switch between these views to give the task at hand more room.</p>
  <p>In Template Studio, adjust typography, genuine font styles, colours, spacing, section order and visibility. Add text, lines, shapes, logos, images and visual signatures. Move, resize, rotate, layer or lock decorative elements; use snapping to help line things up.</p>
  <p><strong>Flow</strong> arranges sections around their measured content. <strong>Freeform</strong> gives sections explicit positions and widths, while their height still follows the content. Long sections continue across pages, and totals follow the final part of the items table.</p>
  <p>Use numeric properties and keyboard controls as alternatives to dragging. Undo and redo cover a bounded history in the open session. Zoom, guides, rulers, grid, light/dark appearance, fullscreen and distraction-free views are workspace aids; they don’t print on the invoice.</p>
 </>},
 {id:'templates',title:'A starting point you can keep',body:<>
  <p>The <Link to="/app/templates">template library</Link> offers Folio, Obsidian, Cobalt, Maison, Signal, Moss, Grid and Mono, plus a separate Blank option. Existing saved designs and historical starter links remain available. Search and filter designs, inspect sample previews, or build and save a reusable design in Studio. Previews use synthetic data.</p>
  <p>Applying a template gives the invoice an independent design snapshot. Changing or deleting the source template doesn’t silently change existing invoices.</p>
  <p>Share or import a design as an <code>.invtheme</code> file. These files contain declarative design data and supported PNG/JPEG resources, not executable templates. Before sharing, review the exact prepared file for literal text and images, including hidden references. Visual signatures start excluded and require your choice to include them.</p>
 </>},
 {id:'pdf',title:'From preview to PDF',body:<>
  <p>Review your A4 pages, then export a PDF. Preview and export use the same measured layout, with selectable text where supported. Multipage invoices are supported, with up to 200 line items within the documented content and financial limits.</p>
  <p>Export checks the saved revision, required details, layout, fonts and images again. Correct blocking issues first. Some decorative overlaps can be acknowledged after review; unsupported glyphs, unsafe structured layouts and missing resources need attention.</p>
  <p>Your app theme doesn’t recolour the document. Check the actual invoice preview before sending, particularly after adding long descriptions, changing fonts or moving sections.</p>
 </>},
 {id:'issued-invoices',title:'Drafts, issued invoices and corrections',body:<>
  <p>Use <Link to="/app/invoices">Invoices</Link> to find, reopen or duplicate your work. Exporting a draft downloads a PDF; it doesn’t issue the invoice.</p>
  <p><strong>Issue</strong> preserves the reviewed PDF and its invoice snapshot together. Downloading that archived PDF retrieves the stored bytes, so later template or contact changes don’t alter it.</p>
  <p>Void keeps the original record and archive. A replacement is a separately numbered draft linked to the original; it doesn’t overwrite history. A source retains its replacement link even if that replacement draft is deleted.</p>
 </>},
 {id:'local-work',title:'Offline, with a spare copy',body:<>
  <p>Your first visit needs a connection. Allow Forma to finish caching; cached app resources, editing and PDF export can then work offline. A different browser profile or site address has a separate workspace. There’s no automatic cloud sync.</p>
  <p>In <Link to="/app/backup">Backup &amp; storage</Link>, save a workspace backup and keep it somewhere private outside the browser. A download starting isn’t proof that the file finished saving. Check that it exists. Backups are unencrypted and can contain customer details, images, signatures, recovery information and issued PDFs.</p>
  <p>Restore validates the file before replacing the whole workspace. It needs room for both copies. Review warnings about older history and invoice numbering; conflicting issued numbers block replacement. The previous workspace is retained until you explicitly remove it. Save a recovery copy first if you need one.</p>
  <p>Browser storage can be cleared or evicted. Keeping a verified backup and important PDFs outside the browser is what protects you if that happens.</p>
 </>},
 {id:'troubleshooting',title:'When something needs a second look',body:<>
  <dl className="guide-answers">
   <div><dt>“Save failed” or “Conflict”?</dt><dd>Keep the tab open and preserve your input. Follow the offered recovery or reload choices. These messages mean the latest changes haven’t committed. Don’t clear site data to resolve a conflict.</dd></div>
   <div><dt>An update is waiting?</dt><dd>Save work in every Forma tab, close all Forma windows, then reopen. Updates wait for older controlled tabs to close. Clearing browser storage isn’t an update step.</dd></div>
   <div><dt>Restore was interrupted?</dt><dd>The previous workspace stays active if staging hasn’t completed. Reopen Forma and reselect your backup to try again. Other stale tabs need to preserve unsaved input and reload before writing.</dd></div>
   <div><dt>An archived PDF fails its integrity check?</dt><dd>Recover it from a verified backup. A newly rendered PDF isn’t a replacement for the original historical bytes.</dd></div>
  </dl>
  <p>Desktop Chromium and Firefox have automated test coverage; owner acceptance is still pending. Windows automated WebKit has an unresolved intermittent startup/offline timing issue, accepted as an initial-beta limitation. Safari and iOS are experimental and unverified. Physical mobile support has not been qualified; responsive tests are not device acceptance. Keep external backups.</p>
  <p>For a problem report, note the app version, browser, operating system, steps and error message. Use synthetic or redacted examples. Don’t send customer backups, signatures, document keys or secrets. Public support is planned through <a href="https://github.com/iimoon/forma/issues">GitHub Issues</a>. The repository has not yet been published. Issues are public: never post invoices, personal information or sensitive attachments. A private security-reporting channel is not yet verified; do not disclose vulnerabilities publicly.</p>
  <p><a href="/docs/help.txt">Read the full technical guide</a> for file-size limits and additional recovery details.</p>
 </>},
]

const privacySections:GuideSection[]=[
 {id:'on-your-device',title:'What stays on this device',body:<>
  <p>Forma stores invoices, contacts, templates, issued PDFs and images in this browser profile on this device. There’s no account, cloud synchronization, analytics or invoice-upload service. Fonts and document rendering run locally.</p>
  <div className="guide-table-wrap"><table className="guide-table"><caption>How Forma uses browser storage</caption><thead><tr><th scope="col">What</th><th scope="col">Where</th></tr></thead><tbody><tr><td>Workspace records and document history</td><td>IndexedDB, in your browser profile</td></tr><tr><td>Images, PDF archives and backup staging</td><td>Local browser-managed storage</td></tr><tr><td>Appearance and editor preferences</td><td>localStorage</td></tr><tr><td>App files for offline use</td><td>Service worker cache</td></tr></tbody></table></div>
  <p>Each browser profile and site origin has its own storage. Opening Forma in another browser or at another address won’t automatically bring your work along.</p>
 </>},
 {id:'network',title:'Local work. A website, still.',body:<>
  <p>Loading or updating Forma requests static application files from its host. That host can see IP addresses and request metadata. A direct link to an invoice can include its local invoice ID in the requested path.</p>
  <p>This is distinct from uploading invoice contents: Forma has no invoice-upload service. Offline use requires an initially cached application; an uncached first visit needs a connection.</p>
  <p>Forma is operated by an independent developer. Hosting is planned on Vercel’s free Hobby tier using its provided subdomain. Vercel processes request metadata to deliver and protect the site. Retention follows its policies and service settings; we do not promise zero logs or a universal deletion period.</p>
 </>},
 {id:'exports',title:'What leaves when you export',body:<>
  <p>PDFs, <code>.invtheme</code> designs and <code>.formabackup</code> archives leave browser storage when you export them. Where you save, email, print or share those files is under your control.</p>
  <p>A workspace backup is <strong>unencrypted</strong>. It can include customer details, issued PDFs, recovery checkpoints and visual signatures. Store it privately, outside the browser, and only restore files from a source you trust.</p>
  <p>Integrity hashes help detect corruption. They don’t authenticate a sender or make an unknown PDF safe.</p>
  <p>Disk-backed download handoff can leave an unencrypted temporary backup in browser-private storage. A later disk-backed backup attempt tries to remove spools older than 24 hours. Cleanup is best effort; there isn’t a guaranteed timer that deletes them. Clearing site data removes these local temporary files too.</p>
 </>},
 {id:'sharing-designs',title:'A reusable design can contain personal details',body:<>
  <p>Template sharing excludes structured invoice data, but names, payment references and other details typed into decorative text can still be personal. Logos, images and hidden resource references can contain private information too.</p>
  <p>Review the exact prepared file before sharing. Approval applies to that payload and needs to be renewed if it changes. Visual signatures start excluded and require an explicit choice to include them.</p>
  <p>A visual signature is an image of a mark. It isn’t a cryptographic digital signature.</p>
 </>},
 {id:'retention',title:'Deleting something doesn’t always remove its history',body:<>
  <p>Deleting a draft keeps minimal deleted-ID and number-reservation records. These reject stale writes and prevent number reuse. Issued and void invoices retain historical PDF bytes, snapshots and replacement relationships.</p>
  <p>Removing an image from the library hides that entry. Immutable image bytes remain available to invoice snapshots and recovery. Removing a source template doesn’t delete the independent design already owned by an invoice.</p>
  <p>After restore, the previous workspace is kept until you explicitly confirm cleanup. An older backup may roll history and numbering back; review the warnings before replacing your current workspace.</p>
 </>},
 {id:'protecting-work',title:'Keep a copy beyond the browser',body:<>
  <p>Clearing site data, browser eviction, losing a device or removing a browser profile can delete local work and cached resources. Persistent-storage permission can reduce some eviction risk, but it isn’t a backup guarantee.</p>
  <p>Keep a verified external workspace backup and the archived PDFs you need. Files downloaded, printed or shared already exist outside Forma’s storage and must be managed separately.</p>
  <Link className="text-link" to="/app/backup">Open Backup &amp; storage<ArrowUpRight size={14} aria-hidden="true"/></Link>
 </>},
 {id:'removing-data',title:'Removing all local Forma data',body:<>
  <p>Export anything you need first. Then use your browser’s site-data controls to remove the data for Forma’s site. This is irreversible and also removes the cached files needed for offline use.</p>
  <p>That action doesn’t delete copies you’ve downloaded, printed, emailed or stored elsewhere. Remove those separately if you need to.</p>
 </>},
 {id:'publication',title:'A note on publication',body:<>
  <p>Forma is being prepared for public beta. Publication is pending acceptance and deployment qualification. Public support is planned through <a href="https://github.com/iimoon/forma/issues">GitHub Issues</a>; the repository has not yet been published. Issues are public: do not post invoices, personal information, backups or sensitive attachments. A private security-reporting channel is not yet verified.</p>
  <p>See <a href="https://vercel.com/legal/privacy-policy">Vercel’s privacy policy</a> for its hosting disclosures. The <a href="/docs/privacy.txt">plain-text privacy reference</a> explains Forma’s local-data behavior.</p>
 </>},
]

function GuidePage({kind}:{kind:'help'|'privacy'}){
 const help=kind==='help'
 const sections=help?helpSections:privacySections
 return <div className="landing-page landing-redesign guide-page">
  <header className="public-header"><Brand/><nav aria-label="Main navigation"><Link to="/">Home</Link><Link to="/help" aria-current={help?'page':undefined}>Help</Link><Link to="/privacy" aria-current={!help?'page':undefined}>Privacy</Link></nav><div className="public-header-actions"><ThemeToggle/><Button asChild><Link to="/app">Open Forma<ArrowUpRight size={16} aria-hidden="true"/></Link></Button></div></header>
  <main id="route-content" tabIndex={-1}>
   <div className="guide-intro"><Link className="guide-back" to="/"><ArrowLeft size={14} aria-hidden="true"/>Back to Forma</Link><h1>{help?<>A little guidance.<br/>A lot of possibility.</>:<>Your business.<br/>Your browser.</>}</h1><p>{help?'From your first line item to a design that feels like you. Here’s how to make yourself at home in Forma.':'A clear look at what Forma keeps, what you share, and what working locally really means.'}</p></div>
   <div className="guide-layout"><nav className="guide-index" aria-label={help?'Help topics':'Privacy topics'}><p>{help?'Find your way':'On this page'}</p><ul>{sections.map(section=><li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}</ul></nav><div className="guide-prose">{sections.map(section=><section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`}><h2 id={`${section.id}-title`}>{section.title}</h2>{section.body}</section>)}<aside className="guide-next"><p>{help?'Keep your work close. Keep a spare copy.':'Looking for the practical side?'}</p><Link className="text-link" to={help?'/privacy':'/help'}>{help?'Read about privacy & local data':'Explore the Forma guide'}<ArrowUpRight size={15} aria-hidden="true"/></Link></aside></div></div>
  </main>
  <PublicFooter/>
 </div>
}

export function HelpPage(){return <GuidePage kind="help"/>}
export function PrivacyPage(){return <GuidePage kind="privacy"/>}
