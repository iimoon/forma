import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { makeVercelConfig } from './prepare-vercel.mjs'

const config = JSON.parse(await readFile('vercel.json', 'utf8'))
const security = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'))
assert.deepEqual(config, makeVercelConfig(security), 'Regenerate vercel.json from the canonical security policy')
assert.deepEqual(Object.keys(config).sort(), ['$schema', 'buildCommand', 'framework', 'installCommand', 'outputDirectory', 'routes'])
assert.equal(config.outputDirectory, 'dist')

// Admission/destination checks only. This does not simulate Vercel's filesystem,
// encoded-path normalization, response delivery, caching or deployment lifecycle.
function select(pathname, method) {
  const headers = {}
  for (const route of config.routes) {
    assert(Object.keys(route).every(key => ['src', 'methods', 'headers', 'continue', 'status', 'dest'].includes(key)))
    if (route.methods && !route.methods.includes(method)) continue
    const pattern = new RegExp(`^${route.src}$`, 'i')
    if (!pattern.test(pathname)) continue
    Object.assign(headers, route.headers)
    if (route.continue) continue
    return { status: route.status, destination: route.dest && pathname.replace(pattern, route.dest), headers }
  }
  assert.fail(`No terminal policy for ${method} ${pathname}`)
}

let cases = 0
for (const method of ['GET', 'HEAD']) {
  for (const pathname of ['/', '/help', '/privacy', '/app', '/app/invoices/synthetic/edit', '/app/templates/new', '/unknown/route', '/parent.with-dot/child']) {
    const selected = select(pathname, method)
    assert.equal(selected.destination, '/index.html', `${method} ${pathname}`)
    assert.equal(selected.headers['Cache-Control'], 'no-cache')
    for (const [key, value] of Object.entries(security)) assert.equal(selected.headers[key], value)
    cases++
  }
  for (const pathname of ['/.vite/manifest.json', '/.env', '/assets/.secret.js', '/nested/.hidden/file']) {
    assert.equal(select(pathname, method).status, 403, `${method} ${pathname}`)
    cases++
  }
  for (const namespace of ['assets', 'icons', 'docs', 'licenses']) {
    assert.equal(select(`/${namespace}`, method).status, 404)
    const pathname = `/${namespace}/missing-without-extension`
    assert.equal(select(pathname, method).destination, pathname, 'Missing static destinations must be left to the host, never the SPA')
    cases += 2
  }
  for (const pathname of ['/assets/example-hash.js', '/icons/forma.svg', '/docs/help.txt', '/licenses/third-party-NOTICES.txt', '/sw.js', '/manifest.webmanifest', '/startup.js', '/missing.js']) {
    const selected = select(pathname, method)
    assert.equal(selected.destination, pathname)
    assert.equal(selected.headers['Cache-Control'], pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
    cases++
  }
}
for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT', 'PROPFIND', 'CUSTOM']) {
  for (const pathname of ['/', '/app/invoices/new', '/assets/example.js', '/.vite/manifest.json']) {
    const selected = select(pathname, method)
    assert.equal(selected.status, 405, `${method} ${pathname}`)
    assert.equal(selected.headers.Allow, 'GET, HEAD')
    cases++
  }
}
console.info(`LOCAL POLICY ONLY: ${cases} route/method fixtures passed; canonical headers/config match. Vercel platform and live-host validation remain required.`)
