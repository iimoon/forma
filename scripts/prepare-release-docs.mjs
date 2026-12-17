import { readFile, writeFile, mkdir } from 'node:fs/promises'
await mkdir('public/docs', { recursive: true })
for (const [source, target] of [['PRIVACY.md', 'privacy.txt'], ['USER_GUIDE.md', 'help.txt']]) {
  await writeFile(`public/docs/${target}`, await readFile(`docs/${source}`))
}
const headers = JSON.parse(await readFile('deploy/security-headers.json', 'utf8'))
await writeFile('deploy/security-headers.conf', Object.entries(headers).map(([key, value]) => `add_header ${key} "${value}" always;`).join('\n') + '\n')
