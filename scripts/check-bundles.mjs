import assert from 'node:assert/strict'
import { readFile, stat, writeFile, mkdir, readdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const manifest = JSON.parse(await readFile('dist/.vite/manifest.json', 'utf8'))
function graph(key, result = new Set()) {
  if (result.has(key)) return result
  const chunk = manifest[key]
  assert(chunk, `Missing chunk ${key}`)
  result.add(key)
  for (const imported of chunk.imports ?? []) graph(imported, result)
  return result
}
const entry = Object.keys(manifest).find(key => manifest[key].isEntry)
assert(entry, 'Missing entry chunk')
const editor = 'src/features/editor/EditorPage.tsx'
const realEditor = 'src/features/editor/InvoiceEditorPage.tsx'
const studio = 'src/features/studio/StudioPage.tsx'
const pdf = 'src/document/pdf.ts'
const backup = 'src/features/backup/BackupPage.tsx'
assert(manifest[editor] && manifest[pdf], 'Editor and PDF must remain dynamic chunks')
assert(manifest[realEditor], 'Real invoice editor must remain a dynamic chunk')
assert(manifest[studio], 'Template Studio must remain a dynamic chunk')
assert(manifest[backup]?.isDynamicEntry, 'Backup & Storage must load on demand')
const backupGraph = graph(backup)
const zipChunks = [...backupGraph].filter(key => /zip-reader|zip-writer/.test(manifest[key].file))
assert(zipChunks.length > 0, 'Expected a lazily loaded ZIP implementation')
const editorGraph = graph(editor)
const pdfGraph = graph(pdf)
const sharedRenderer = new Set([...editorGraph].filter(key => pdfGraph.has(key)))
const heavyRenderer = [...sharedRenderer].filter(key => !graph(entry).has(key))
const results = []
for (const [name, routeKey] of [
  ['landing', 'src/features/landing/LandingPage.tsx'],
  ['workspace', 'src/features/dashboard/DashboardPage.tsx'],
  ['templates', 'src/features/templates/TemplatesPage.tsx'],
]) {
  const keys = new Set([...graph(entry), ...graph(routeKey)])
  assert(!keys.has(editor) && !keys.has(realEditor) && !keys.has(pdf), `${name} eagerly loads renderer`)
  assert(!keys.has(studio), `${name} eagerly loads Template Studio`)
  assert(!keys.has(backup) && zipChunks.every(key => !keys.has(key)), `${name} eagerly loads backup ZIP code`)
  assert(heavyRenderer.every(key => !keys.has(key)), `${name} eagerly loads shared renderer code`)
  const files = [...new Set([...keys].map(key => manifest[key].file))]
  let bytes = 0, gzipBytes = 0
  for (const file of files) {
    const buffer = await readFile(`dist/${file}`)
    bytes += buffer.length; gzipBytes += gzipSync(buffer).length
  }
  results.push({ route: name, javascriptBytes: bytes, gzipBytes, files })
}
// Optional Studio tools must not become part of ordinary invoice content loading.
const draftEditor = 'src/features/editor/InvoiceDraftEditor.tsx'
const resources = 'src/features/studio/ResourcePanel.tsx'
const designPanel = 'src/features/studio/InvoiceDesignPanel.tsx'
const selection = 'src/features/studio/SelectionOverlay.tsx'
for (const key of [draftEditor, resources, designPanel, selection]) assert(manifest[key], `Missing lazy boundary ${key}`)
assert(!graph(realEditor).has(draftEditor), 'Creation eagerly loads draft editor/font measurement')
assert(!graph(draftEditor).has(designPanel), 'Content eagerly loads design inspector')
assert(!graph(studio).has(resources) && !graph(designPanel).has(resources), 'Optional resources eagerly loaded')
assert(!graph(studio).has(selection) && !graph(draftEditor).has(selection), 'Selection tools must remain deferred')
for (const [name, key] of [['invoice-creation', realEditor], ['invoice-content', draftEditor], ['studio', studio], ['backup', backup]]) {
  const keys = new Set([...graph(entry), ...graph(key)])
  if (key !== backup) assert(!keys.has(backup) && zipChunks.every(chunk => !keys.has(chunk)), `${name} eagerly loads backup ZIP code`)
  const files = [...new Set([...keys].map(value => manifest[value].file))]
  let javascriptBytes=0, gzipBytes=0
  for(const file of files){const bytes=await readFile(`dist/${file}`);javascriptBytes+=bytes.length;gzipBytes+=gzipSync(bytes).length}
  results.push({route:name,javascriptBytes,gzipBytes,files})
}
const javascript = [...new Set(Object.values(manifest).map(chunk => chunk.file).filter(file => file.endsWith('.js')))]
let totalJavaScriptBytes = 0
for (const file of javascript) totalJavaScriptBytes += (await stat(`dist/${file}`)).size
// Lazy loading must not sacrifice first-use offline assets after installation.
const worker=await readFile('dist/sw.js','utf8')
const precachedFiles=(await readdir('dist/assets')).filter(file=>/\.(js|css|woff2?|ttf)$/.test(file)).map(file=>`assets/${file}`)
precachedFiles.push('index.html','startup.js','manifest.webmanifest',...(await readdir('dist/licenses')).filter(file=>file.endsWith('.txt')).map(file=>`licenses/${file}`))
precachedFiles.push(...(await readdir('dist/icons')).map(file=>`icons/${file}`))
precachedFiles.push(...(await readdir('dist/docs')).map(file=>`docs/${file}`))
for(const file of precachedFiles)assert(worker.includes(file), `Offline precache misses ${file}`)
const report = { note: 'Static import graphs, excluding background service-worker precaching. Sizes sum per-file gzip, not transfer headers.', milestone0MainBytes: 1715810, offlinePrecacheFilesChecked: precachedFiles.length, routes: results, totalJavaScriptBytes, lazyBoundaries: {draftEditor,designPanel,resources,selection}, editorFile: manifest[editor].file, pdfFile: manifest[pdf].file }
await mkdir('artifacts/milestone-1a', { recursive: true })
await writeFile('artifacts/milestone-1a/bundles.json', JSON.stringify(report, null, 2))
console.info(JSON.stringify(report, null, 2))
