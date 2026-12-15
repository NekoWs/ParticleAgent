import test from 'node:test'
import assert from 'node:assert/strict'
import type { Frame, Point } from 'particle-viewer/src/preview/model.ts'
import { setLanguage } from '../src/i18n.ts'
import { checkTimeline } from '../src/validation.ts'

const empty: Frame = { points: [], segments: [], count: 0 }
const point: Point = { position: [0, 0, 0], color: [1, 1, 1, 1], scale: 1, look: {} }
const timeline = (duration: number, frame: (tick: number) => Frame) =>
  checkTimeline({ duration, frame }, () => true, String, undefined, undefined, undefined, true)

function sprite(alpha: number, color: [number, number, number] = [1, 1, 1], x = 0): Frame {
  return { ...empty, count: 1, points: [{ ...point, color: [...color, alpha], position: [x, 0, 0] }] }
}

test('finds short brightness peaks between the four review samples, plus an interior gap', async () => {
  const result = await timeline(80, tick => {
    if (tick < 4 || (tick >= 46 && tick < 64) || tick >= 72) return empty
    const alpha = tick === 17 ? 1 : tick === 37 ? .7 : tick > 65 ? (72 - tick) / 40 : .2
    return sprite(alpha, [1, 1, 1], tick / 100)
  })
  assert.ifError(result.error)
  assert.match(result.review!, /可见 0\.2–3\.55s · 末尾留白约 0\.4s/)
  assert.match(result.review!, /中段空窗 2\.3–3\.2s/)
  assert.match(result.review!, /0\.85s 100% \/ 1\.85s 70%/)
  assert.match(result.review!, /邻帧最大亮度落差 0\.8→0\.85s（20%→100%）/)
  assert.doesNotMatch(result.review!, /随后清空|采样坐标几乎不动/)
})

test('reports a bright final cut and unchanged coordinates in English', async () => {
  setLanguage('en', false)
  try {
    const result = await timeline(30, tick => tick < 28 ? sprite(.9) : empty)
    assert.ifError(result.error)
    assert.match(result.review!, /Last visible tick still has 100% of peak brightness/)
    assert.match(result.review!, /Sampled positions are nearly unchanged from 0–1\.35s/)
    const persistent = await timeline(12, () => sprite(.9))
    assert.match(persistent.review!, /output remains at the end/)
    assert.doesNotMatch(persistent.review!, /before clearing/)
  } finally {
    setLanguage('zh-CN', false)
  }
})

test('finds sparse packed output between sample indexes without materializing points', async () => {
  const values = new Float32Array(257 * 8)
  values.set([1, 0, 0, 1, 1, 1, 1, 1], 131 * 8)
  const result = await timeline(40, tick => tick !== 13 ? empty : {
    ...empty,
    count: 257,
    densePoints: [{ values, count: 257, origin: [0, 0, 0], look: {}, age: tick, life: 40 }],
    get points(): Point[] { throw new Error('Do not materialize dense points') },
  })
  assert.ifError(result.error)
  assert.match(result.review!, /可见 0\.65–0\.65s/)
  assert.match(result.review!, /亮度总量峰值 0\.65s/)
})

test('includes ribbon edges and lingering colored trails in the audit even with live sprites', async () => {
  const red: Point = { ...point, color: [1, 0, 0, 1], position: [0, 3, 0] }
  const transparent: Point = { ...point, color: [0, 0, 0, 0] }
  const trail: Point = { ...transparent, look: { trail_color: [[0, 1, 1, 1], null] } }
  const result = await timeline(40, tick => ({
    ...sprite(.01),
    segments: tick < 18 ? [{ from: transparent, to: transparent, edge: [red, red], range: [0, 1] }] : [],
    trails: tick >= 18 ? [{ point: trail, opacity: 1, history: [[0, 0, 0], [0, -2, 0]], partial: 1 }] : [],
  }))
  assert.ifError(result.error)
  assert.match(result.review!, /跨度 XYZ 约 0×2×0 格/)
  assert.match(result.review!, /明显色变 .*（#f[0-9a-f]{5}→#0[0-9a-f]{5}）/)
})

test('studio bounds ignore dormant outliers and keep brief excursions between review frames', async () => {
  const result = await timeline(40, i => sprite(i ? 1 : 0, [1,1,1], !i ? -15000 : i === 13 ? 12 : i / 40))
  assert.ok(result.bounds)
  const x = result.bounds.map(p => p[0])
  assert.equal(Math.max(...x),12)
  assert.ok(Math.min(...x) >= 0)
  const quick = await checkTimeline({duration:40,frame:() => sprite(1)}, () => true, String, undefined, undefined, undefined, false)
  assert.equal(quick.moments,undefined)
  assert.doesNotMatch(quick.review!,/亮度总量峰值/)
})
