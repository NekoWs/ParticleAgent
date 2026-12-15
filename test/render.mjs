// Local-only visual QA. Render real Viewer frames without touching the user's browser.
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { maxFilmstripFrames } from '../src/viewer-protocol.ts'
import { launch } from './launch.mjs'

const sources = process.argv.slice(2)
const frames = sources[0]?.startsWith('--frames=') ? Number(sources.shift().slice(9)) : undefined
if (frames !== undefined && (!Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames))
  throw new Error('Invalid frame count')
if (!sources.length || sources.some(path => !path.endsWith('.mcfunction')))
  throw new Error('Pass one or more paths to .mcfunction files')
const server = await createServer({ logLevel: 'error', server: {host:'127.0.0.1', port:0, watch:null, hmr:false} })
await server.listen()
const browser = await launch()
try {
  const page = await browser.newPage({ locale:'zh-CN', viewport:{width:1280, height:850} })
  page.on('pageerror', error => console.error(error.message))
  await page.emulateMedia({ reducedMotion:'reduce' })
  await page.goto(server.resolvedUrls.local[0])
  await page.getByText('6,720 粒子',{exact:true}).waitFor()
  for (const path of sources) {
    const { images, times, error, review, warning } = await page.evaluate(async ({code, frames}) => {
      const {viewer} = await import('/src/bridge.ts')
      const check = await viewer.validate(code, true, true)
      if (check.error) return check
      if (frames) return { ...check, ...await viewer.filmstrip({frames}, code) }
      return { ...check, images:[await viewer.capture(true, code)] }
    }, {code:await readFile(path, 'utf8'), frames})
    console.log(path, error || warning || '', review ?? '')
    if (!images) { process.exitCode = 1; continue }
    if (frames && (times.length !== frames || images.length !== Math.ceil(frames/6)))
      throw new Error('Missing filmstrip pages')
    for (const [index, image] of images.entries()) {
      const suffix = frames ? '.page-' + (index+1) + '.jpg' : '.jpg'
      await writeFile(path.replace(/\.mcfunction$/, suffix), Buffer.from(image.split(',')[1], 'base64'))
    }
  }
} finally {
  await browser.close()
  await server.close()
}
