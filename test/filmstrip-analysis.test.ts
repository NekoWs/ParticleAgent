import test from 'node:test'
import assert from 'node:assert/strict'
import { measureFilmstrip, measureFramePixels, summarizeFilmstrip } from '../src/filmstrip-analysis.ts'
import { setLanguage } from '../src/i18n.ts'

const width = 320, height = 240
type Patch = readonly [left: number, top: number, right: number, bottom: number, rgb: readonly [number, number, number]]

function frame(...patches: Patch[]) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < pixels.length; i += 4) pixels.set([22, 27, 43, 255], i)
  for (const [left, top, right, bottom, rgb] of patches) {
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) pixels.set([...rgb, 255], 4 * (y * width + x))
    }
  }
  return measureFramePixels(width, height, pixels)
}

test('ignores the bright timestamp and dark grid', () => {
  const background = frame(
    [8, 6, 89, 24, [255, 255, 255]],
    [0, 90, width, 93, [66, 72, 95]],
    [90, 0, 92, height, [61, 55, 80]],
  )
  assert.equal(background.faint, true)
  assert.equal(background.white, false)
  assert.equal(background.edge, false)
})

test('recognizes a small saturated accent, broad near-white light, and edge contact', () => {
  const accent = frame([156, 102, 169, 120, [38, 45, 209]])
  assert.equal(accent.faint, false)
  assert.equal(accent.small, true)
  assert.equal(accent.white, false)
  const white = frame([95, 75, 220, 160, [249, 248, 242]])
  assert.equal(white.white, true)
  assert.equal(white.edge, false)
  const atEdge = frame([0, 68, 25, 180, [187, 90, 232]])
  assert.equal(atEdge.edge, true)
  assert.equal(atEdge.white, false)
})

test('calibrates a thin stroke against the target plane only when footage stays faint or tiny', () => {
  const speck = frame([156,102,169,120,[38,90,240]])
  const normal = frame([75,70,190,168,[128,150,240]])
  const times = [1,2,3]
  assert.match(summarizeFilmstrip([speck,normal,speck],times,.0273), /0\.055/)
  assert.doesNotMatch(summarizeFilmstrip([speck,normal,normal],times,.0273), /0\.055/)
  assert.doesNotMatch(summarizeFilmstrip([speck,speck,speck],times,Infinity), /Infinity/)
})

test('thin widely distributed particles can need diameter compensation even when most frames span the sheet', () => {
  const dim = frame()
  const wide = frame([27,115,287,117,[158,210,210]])
  const shots = [dim,wide,wide,wide,dim], times = [0,1,2,3,4]
  const source = 'size .006; size 0.009; size 0.011; /* size 0.9; */\n# size 0.8;'
  assert.match(summarizeFilmstrip(shots,times,.01674,source),/0\.009.*0\.54.*3\.7/)
  assert.match(summarizeFilmstrip(shots,times,.01674,'size .006; size .012; size .013; size .02;'),/0\.0125.*0\.75.*2\.7/)
  assert.doesNotMatch(summarizeFilmstrip(shots,times,.01674,'size .006;'),/scale≈1/)
  assert.doesNotMatch(summarizeFilmstrip(shots,times,.004,source),/scale≈1/)
})

test('does not call a narrow bright stroke small when it spans the frame', () => {
  const stroke = frame([27, 115, 287, 117, [158, 210, 210]])
  assert.equal(stroke.small, false)
})

test('summarizes adjacent timestamps and sustained layout without claiming motion stops', () => {
  setLanguage('en', false)
  try {
    const blank = frame()
    const settled = frame([91, 70, 214, 175, [160, 128, 200]])
    const moved = frame([158, 70, 281, 175, [160, 128, 200]])
    const output = summarizeFilmstrip([blank, settled, settled, settled, moved, blank], [0, .5, 1, 1.7, 2.2, 3])
    assert.match(output, /0s, 3s very little discernible light/)
    assert.match(output, /0\.5s–1\.7s similar highlight layout across samples/)
    assert.doesNotMatch(summarizeFilmstrip([settled, moved, settled], [0, .6, 1.2]), /similar highlight layout/)
    assert.doesNotMatch(summarizeFilmstrip([settled, settled, settled], [0, 3, 6]), /similar highlight layout/)
  } finally {
    setLanguage('zh-CN', false)
  }
})

test('returns no optional evidence without a DOM', async () => {
  assert.equal(await measureFilmstrip({ images: ['data:image/jpeg;base64,broken'], times: [0] }), '')
})
