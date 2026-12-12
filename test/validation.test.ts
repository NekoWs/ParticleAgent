import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTimeline, emptyOutputWarning, outputError, formulaHint } from '../src/validation.ts'
import type { Frame, Point } from 'particle-viewer/src/preview/model.ts'

const empty: Frame = { points: [], segments: [], count: 0 }
const point: Point = { position: [0, 0, 0], color: [1, 0, 0, .5], scale: 1, look: {} }
function broken(kind = 'nan'): Frame {
  const counts = { nan: 0, positiveInfinity: 0, negativeInfinity: 0, floatOverflow: 0, [kind]: 1 }
  return { ...empty, nonFinite: { ...counts, fields: [{ layer: 'ring', field: 'pos.x', ...counts }] } }
}

test('delays and fades can have empty frames, a single late error stops verification', async () => {
  const valid = await checkTimeline({ duration: 181, frame: tick => tick === 90 ? { ...empty, count: 1, points: [point] } : empty }, () => true, String)
  assert.equal(valid.checked, 182)
  assert.equal(valid.count, 1)
  assert.equal(valid.transparent, undefined)
  assert.match(valid.review!, /tick 90/)
  for (const [kind, expected] of [['nan','NaN 1'],['positiveInfinity','Inf 1'],['negativeInfinity','Inf 1'],['floatOverflow','浮点溢出 1']]) {
    const bad = await checkTimeline({ duration: 10, frame: t => t === 2 ? broken(kind) : empty }, () => true, String)
    assert.equal(bad.checked, 3)
    assert.ok(bad.error?.includes(expected) && bad.error.includes('tick 2') && bad.error.includes('ring.pos.x'))
  }
})

test('exception, budget and cancellation cannot produce a pass', async () => {
  const model = { duration: 300, frame: (tick: number) => { if (tick === 42) throw new Error('bad formula'); return empty } }
  assert.match((await checkTimeline(model, () => true, String)).error!, /tick 42.*bad formula/)
  assert.match((await checkTimeline(model, () => true, String, undefined, 0)).error!, /超时/)
  let active = true
  const result = await checkTimeline({ ...model, prepareFrame() { active = false; return false } }, () => active, String)
  assert.match(result.error!, /取消/)
})

test('diagnostic points at an easing function missing endpoints, respecting nested commas', () => {
  const source = 'ease_in_out(clamp(p / 0.5, 0, 1))'
  const formula = { from: 3, to: 3 + source.length, source, label: 'gather' }
  const hint = () => formulaHint('ab\n' + source, [formula])
  assert.match(outputError(broken(), 0, hint)!, /第 2 行 ease_in_out\(a, b, t\)/)
  assert.doesNotMatch(outputError(broken('positiveInfinity'), 0, hint)!, /ease_in_out/)
  assert.equal(formulaHint('', [{ ...formula, source: source.replace('out(', 'out(0, 1, ') }]), undefined)
})

test('a fully empty effect receives a warning without failing verification', async () => {
  const result = await checkTimeline({ duration: 1, frame: () => empty }, () => true, String)
  assert.deepEqual(result, { checked: 2, count: 0 })
  const { duration, count } = { duration: 1, count: result.count }
  assert.match(emptyOutputWarning({ kind: 'compose', name: 'ring', dryrun: false, emitters: [] }, duration, count)!, /均未输出粒子/)
  assert.equal(emptyOutputWarning({ kind: 'help', offset: 0, dryrun: false }, duration, count), undefined)
  assert.equal(emptyOutputWarning({ kind: 'camera', offset: 0, dryrun: false }, duration, count), undefined)
  assert.equal(emptyOutputWarning({ kind: 'compose', name: 'ring', dryrun: true, emitters: [] }, duration, count), undefined)
})

test('an existing tick zero is reused and a fractional endpoint is evaluated exactly', async () => {
  const ticks: number[] = []
  const result = await checkTimeline({ duration: 1.5, frame(tick) {
    ticks.push(tick)
    if (tick === 1.5) throw new Error('endpoint')
    return empty
  } }, () => true, String, undefined, undefined, { ...empty, count: 8 })
  assert.deepEqual(ticks, [1, 1.5])
  assert.deepEqual(result, { checked: 2, count: 8, error: 'tick 1.5 · Error: endpoint' })
  assert.match((await checkTimeline({ duration: -.5, frame: () => empty }, () => true, String)).error!, /无效/)
})

test('a costly final frame cannot turn an expired budget into a pass', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const result = await checkTimeline({ duration: 0, frame() {
    now = 100
    return empty
  } }, () => true, String, undefined, 15)
  assert.match(result.error!, /超时/)
})

test('visual review reads packed output in place and describes changes across the timeline', async () => {
  const result = await checkTimeline({ duration: 100, frame(tick) {
    const values = new Float32Array([0, 0, 0, 1, 0, 0, tick / 100, 1, tick, 2, 3, 1, 0, 0, tick / 100, 1])
    return {
      ...empty, count: 2, regularPoints: [],
      densePoints: [{ values, count: 2, look: {}, age: tick, life: 100, origin: [2, 3, 4] }],
      get points(): Point[] { throw new Error('dense points must not be materialized') },
    }
  } }, () => true, String)
  assert.equal(result.error, undefined)
  assert.match(result.review!, /平均α 0\.15\/0\.4\/0\.65\/0\.88/)
  assert.match(result.review!, /最大跨度XYZ 88×2×3/)
  assert.deepEqual(result.bounds?.slice(-2), [[2,3,4],[90,5,7]])
  assert.match(result.review!, /色均值 #ff0000/)
})

test('only alpha zero throughout playback qualifies for the transparency warning', async () => {
  const transparent: Point = { ...point, color: [1, 0, 0, 0] }
  const create = (onlyTransparent: boolean) => checkTimeline({ duration: 10, frame: tick =>
    ({ ...empty, count: 1, points: [tick === 3 && !onlyTransparent ? point : transparent] }) }, () => true, String)
  const blank = await create(true)
  assert.equal(blank.transparent, true)
  assert.match(emptyOutputWarning({ kind: 'compose', name: 'ring', dryrun: false, emitters: [] }, 10, 1, blank.transparent)!, /完全透明/)
  assert.equal((await create(false)).transparent, undefined)
  const trail = { point: { ...transparent, look: { trail_color: [[1, 1, 1, .5], null] } } as Point,
    history: [point.position, [0, 1, 0] as Point['position']], partial: 1, opacity: 1 }
  const withTrail = await checkTimeline({ duration: 10, frame: () =>
    ({ ...empty, count: 1, points: [transparent], trails: [trail] }) }, () => true, String)
  assert.equal(withTrail.transparent, undefined)
})

test('ribbon-only samples and camera clipping are visible in the review', async () => {
  const far: Point = {...point, position: [0, 5, 0], color:[0,1,1,1]}
  const near: Point = {...far,position:[0,4,0]}
  const result = await checkTimeline({ duration:10,
    camera:{ position:[0,0,5], target:[0,0,0], fov:30, smooth:0 },
    frame: () => ({...empty,count:10,segments:Array.from({length:9},()=>({from:far,to:near}))}) }, () => true, String)
  assert.match(result.review!,/色均值 #00ffff/)
  assert.match(result.review!,/相机上下边界/)
  assert.equal(result.transparent,undefined)
})
