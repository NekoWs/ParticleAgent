// Local-only visual QA. Render real Viewer frames without touching the user's browser.
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { maxFilmstripFrames } from '../src/viewer-protocol.ts'
import { launch } from './launch.mjs'

const sources = process.argv.slice(2)
const frames = sources[0]?.startsWith('--frames=') ? Number(sources.shift().slice(9)) : undefined
const inspect = sources[0]?.startsWith('--inspect=') ? Number(sources.shift().slice(10)) : undefined
if (inspect !== undefined && (!Number.isFinite(inspect) || inspect < 0 || frames !== undefined))
  throw new Error('Pass --inspect=seconds separately from --frames')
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
    const { images, times, error, review, warning } = await page.evaluate(async ({code, frames, inspect}) => {
      const {viewer} = await import('/src/bridge.ts')
      const check = await viewer.validate(code, true, true)
      if (check.error) return check
      if (inspect !== undefined) {
        const photo = () => viewer.filmstrip({frames:1, start:inspect, end:inspect}, code)
        const before = await photo()
        const sheet = await viewer.filmstrip({frames:1, start:inspect, inspect:true}, code)
        const after = await photo()
        if (!before.view || before.view !== after.view || !(before.unitsPerPixel > 0) ||
            before.unitsPerPixel !== after.unitsPerPixel || sheet.unitsPerPixel || sheet.times[0] !== inspect ||
            sheet.images.length !== 1 || sheet.images[0] === before.images[0])
          throw new Error('Incorrect inspection or changed camera')
        return { ...check, ...sheet }
      }
      if (frames) return { ...check, ...await viewer.filmstrip({frames}, code) }
      return { ...check, images:[await viewer.capture(true, code)] }
    }, {code:await readFile(path, 'utf8'), frames, inspect})
    console.log(path, error || warning || '', review ?? '')
    if (!images) { process.exitCode = 1; continue }
    if (frames && (times.length !== frames || images.length !== Math.ceil(frames/6)))
      throw new Error('Missing filmstrip pages')
    for (const [index, image] of images.entries()) {
      const suffix = inspect !== undefined ? '.inspect.jpg' : frames ? '.page-' + (index+1) + '.jpg' : '.jpg'
      await writeFile(path.replace(/\.mcfunction$/, suffix), Buffer.from(image.split(',')[1], 'base64'))
    }
  }
} finally {
  await browser.close()
  await server.close()
}
