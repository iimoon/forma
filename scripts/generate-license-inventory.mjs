import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const lock = JSON.parse(await readFile('package-lock.json', 'utf8')), packages = [], notices = [], missingProductionNotices = []
const existingNotices = await readFile('public/licenses/editor-interactions-NOTICES.txt', 'utf8')
// Exact-version supplemental notices cover code bundled inside this package.
// A version change must receive its own review rather than inherit this mapping.
const supplementalNotices = new Map([
  ['@pdf-lib/fontkit@1.1.1', 'public/licenses/fontkit-1.1.1-NOTICES.txt'],
])
for (const file of supplementalNotices.values()) await readFile(file, 'utf8')
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue
  const name = path.split('node_modules/').at(-1), license = entry.license ?? 'UNDECLARED'
  let files = []
  try { files = (await readdir(path)).filter(file => /^(licen[sc]e|copying|notice)([._-].*)?$/i.test(file)) } catch { /* Optional platform package absent; retain its locked metadata. */ }
  const existingNotice = supplementalNotices.get(`${name}@${entry.version}`)
    ?? (!files.length && existingNotices.includes(`${name} ${entry.version} (`) ? 'public/licenses/editor-interactions-NOTICES.txt' : null)
  packages.push({ path, name, version: entry.version, license, development: Boolean(entry.dev), optional: Boolean(entry.optional), noticeFiles: files, existingNotice })
  if (!entry.dev) {
    notices.push(`\n=== ${name}@${entry.version} (${license}) ===\n`)
    if (existingNotice) notices.push(`Notice already distributed in ${existingNotice}.\n`)
    else if (!files.length) { missingProductionNotices.push(`${name}@${entry.version}`); notices.push('License text not found in installed package; metadata only. Owner review required.\n') }
    for (const file of files) { try { notices.push(await readFile(join(path, file), 'utf8')) } catch { notices.push(`Could not read ${file}; owner review required.`) } }
  }
}
await mkdir('public/licenses', { recursive: true })
await writeFile('public/licenses/third-party-NOTICES.txt', 'Forma third-party notices\nGenerated from exact locked production dependency metadata and installed package notices.\nThis inventory is not a first-party license grant or legal compliance certification.\n' + notices.join('\n'))
await writeFile('docs/DEPENDENCY_LICENSE_INVENTORY.json', JSON.stringify({ lockfileVersion: lock.lockfileVersion, applicationDistributionLicense: 'MIT', scope: 'All locked packages; public notices include the production-dependency superset, not a claim every package is bundled.', missingProductionNotices, packages }, null, 2) + '\n')
console.log(JSON.stringify({ packages: packages.length, productionPackages: packages.filter(p => !p.development).length, missingProductionNotices }))
