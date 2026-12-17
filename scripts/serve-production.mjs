// Loopback-only static deployment qualification tool, not an application backend.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
const root = resolve('dist'), port = Number(process.argv[2] ?? 4177)
const headers = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'))
const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' }
const server = createServer(async (request, response) => {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value)
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return }
  let pathname
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname) }
  catch { response.writeHead(400).end(); return }
  if (pathname.split('/').some(part => part.startsWith('.'))) { response.writeHead(403).end(); return }
  const file = resolve(root, '.' + pathname)
  if (file !== root && !file.startsWith(root + sep)) { response.writeHead(403).end(); return }
  let bytes, extension = extname(file)
  try { bytes = await readFile(file === root ? resolve(root, 'index.html') : file); if (file === root) extension = '.html' }
  catch {
    if (extension || /^\/(assets|icons|licenses|docs)(\/|$)/.test(pathname)) { response.writeHead(404).end(); return }
    bytes = await readFile(resolve(root, 'index.html')); extension = '.html'
  }
  response.setHeader('Content-Type', types[extension] ?? 'application/octet-stream')
  response.setHeader('Cache-Control', pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  response.setHeader('Content-Length', bytes.length)
  response.end(request.method === 'HEAD' ? undefined : bytes)
})
server.listen(port, '127.0.0.1', () => console.log(`Qualification static server: http://127.0.0.1:${port}`))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close())
