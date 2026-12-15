import test from 'node:test'
import assert from 'node:assert/strict'
import { timingHint } from '../src/production.ts'
import { visibleBounds } from '../src/visual-review.ts'
import type { Point } from 'particle-viewer/src/preview/model.ts'

test('time intervals accidentally used as easing outputs get a localized hint, not a source rewrite', () => {
  const src = 'let s = time.s;\n/* ease_in_out(2,3,s) */\nlet up = ease_in_out(2.5, 4, s);\nlet down = ease_in_out(5,6,time.s);'
  assert.match(timingHint(src), /3, 4.*ease_in_out\(2.5, 4, s\).*smoothstep/)
  assert.equal(timingHint('let s = time.s; ease_in_out(0,1,s) + ease_in_out(2,4,s/4) + ease_in_out(1,2,p)'), '')
  assert.equal(timingHint('/* ease_in_out(2, 4,time.s) */\n# ease_in_out(2,4,time.s)'), '')
})

test('inspection fits hidden outliers, sprite size, dense points, ribbon edges and non-straight trails correctly', () => {
  const p: Point = {position:[0,0,0], look:{size:[1,2]}, color:[1,1,1,1], scale:1}
  const [lo,hi] = visibleBounds({
    count:3, points:[], regularPoints:[p, {...p,position:[0,0,1e7],color:[1,1,1,0]}],
    densePoints:[{origin:[3,0,0], look:p.look, age:0, life:40, count:1, values:new Float32Array([1,0,0,1,1,1,1,2])}],
    segments:[{from:p, to:p, range:[0,1], edge:[{...p,position:[0,3,0]}, {...p,position:[0,-3,0]}]}],
    trails:[{point:p, history:[[0,0,0],[-7,0,5],[0,0,10]], partial:1, opacity:1}],
  }, trail => trail.history)
  assert.ok(lo[0] <= -7 && lo[1] <= -3 && lo[2] <= -1)
  assert.ok(hi[0] >= 6 && hi[1] >= 3 && hi[2] >= 10 && hi[2] < 12)
})
