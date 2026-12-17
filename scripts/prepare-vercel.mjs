import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Static destinations terminate routing: a missing asset cannot become index.html.
// Keep this preparation independent of the loopback qualification server.
export function makeVercelConfig(securityHeaders) {
  const methods = ['GET', 'HEAD']
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: 'vite',
    installCommand: 'npm ci',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    routes: [
      { src: '/.*', headers: { ...securityHeaders, 'Cache-Control': 'no-cache' }, continue: true },
      { src: '/(?:.*\\/)?\\..*', methods, status: 403 },
      { src: '/(?:assets|icons|docs|licenses)', methods, status: 404 },
      { src: '/assets/(.*)', methods, dest: '/assets/$1', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
      { src: '/(icons|docs|licenses)/(.*)', methods, dest: '/$1/$2' },
      { src: '/(.*\\.[^/]*)', methods, dest: '/$1' },
      { src: '/.*', methods, dest: '/index.html' },
      { src: '/.*', status: 405, headers: { Allow: 'GET, HEAD' } },
    ],
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  const headers = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'))
  await writeFile('vercel.json', JSON.stringify(makeVercelConfig(headers), null, 2) + '\n')
  console.info('Prepared vercel.json; no build, deployment or platform validation performed.')
}
