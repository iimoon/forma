import { createCanvas, loadImage } from '@napi-rs/canvas'
import { readFile, writeFile } from 'node:fs/promises'
const icon = await loadImage(await readFile('public/icons/forma.svg'))
for (const size of [180, 192, 512]) {
  const canvas = createCanvas(size, size)
  canvas.getContext('2d').drawImage(icon, 0, 0, size, size)
  await writeFile(`public/icons/forma-${size}.png`, canvas.toBuffer('image/png'))
}
