import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTimeline, outputError, formulaHint } from '../src/validation.ts'
import type { Frame } from 'particle-viewer/src/preview/model.ts'

const empty: Frame = { points: [], segments: [], count: 0 }
function broken(kind = 'nan'): Frame {
  const counts = { nan: 0, positiveInfinity: 0, negativeInfinity: 0, floatOverflow: 0, [kind]: 1 }
  return { ...empty, nonFinite: { ...counts, fields: [{ layer: 'ring', field: 'pos.x', ...counts }] } }
}

test('delays and fades can have empty frames, a single late error stops verification', async () => {
  const valid = await checkTimeline({ duration: 181, frame: () => empty }, () => true, String)
  assert.deepEqual(valid, {checked: 182})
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
  const hint = formulaHint('ab\n' + source, [formula])
  assert.match(outputError(broken(), 0, hint)!, /第 2 行 ease_in_out\(a, b, t\)/)
  assert.equal(formulaHint('', [{ ...formula, source: source.replace('out(', 'out(0, 1, ') }]), undefined)
})
