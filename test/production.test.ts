import test from 'node:test'
import assert from 'node:assert/strict'
import { wantsProduction } from '../src/production.ts'
import { defaultModel } from '../src/types.ts'
import { reviewTimes } from '../src/review-times.ts'
import { patch } from '../src/patch.ts'

test('route open commissions, specific compositions, edits, and Q&A separately', () => {
  const auto = (prompt: string) => wantsProduction(prompt, false, 'auto')
  assert.ok(auto('使用 design-particle-vfx 做一个流畅炫酷的特效'))
  assert.ok(auto('做一座悬浮的机械沙漏，细密花纹的外壳由齿轮控制，金砂从瓶口倒流，停顿后突然碎裂。'))
  assert.ok(auto('帮我设计一座完整的机械神庙，少量金色火花，多个机关依次启动。'))
  assert.ok(auto('Create a cinematic scene of a glowing kinetic sculpture'))
  assert.ok(!auto('Create a blue horizontal ring, radius 2, 96 points, for 5 seconds.'))
  assert.ok(!auto('做一个蓝色圆环'))
  assert.ok(!auto('如何设计大型特效？'))
  assert.ok(!wantsProduction('只读，解释这个特效', true, 'studio'))
  assert.ok(!wantsProduction('设计一场大型演出', false, 'quick'))
  assert.ok(!wantsProduction('把特效改成红色', true, 'auto'))
  assert.ok(wantsProduction('设计一场大型演出', true, 'studio'))
})

test('DeepSeek Flash has its own limits without changing unrelated configurations', () => {
  const flash = defaultModel('deepseek-flash')
  assert.equal(flash.context, 1024 * 1024)
  assert.equal(flash.output, 384 * 1024)
  assert.equal(defaultModel('custom-flash').output, 192 * 1024)
})

test('studio preserves adjacent accents, lead in and exit, and returns exactly the requested frames', () => {
  const times = reviewTimes(7.5, 8, [4.95, 4.45, 4.45, 5, NaN, Infinity, -1, 7.5])
  assert.ok(times.includes(4.45) && times.includes(4.95))
  assert.ok(times[0] < 1 && times.at(-1)! > 6.5)
  for (let frames = 1; frames <= 30; frames++) {
    const shots = reviewTimes(1, frames, [0, .2, .21, .32, .71, .99, 1, NaN])
    assert.equal(shots.length, frames)
    assert.ok(shots.every((t,i) => t >= 0 && t < 1 && (!i || t > shots[i-1])))
  }
  assert.throws(() => reviewTimes(3, 31, []))
  const previous = [.1, 1, 2.45, 3.7]
  assert.deepEqual(reviewTimes(4,4,[1],previous),previous)
  assert.ok(reviewTimes(4,4,[1.05],previous).includes(1.05))
  assert.deepEqual(reviewTimes(4,4,[],[.1,.1,2,3]),[.5,1.5,2.5,3.5])
})

test('patch errors identify the failed anchor and quote only text that was read', () => {
  const known = 'part A\nlet shade = rgb(0.1,0.2,0.3);\n'
  const source = known + 'unread'
  assert.throws(() => patch(source, [
    {old:'part A', replacement:'alpha'},
    {old:'let shade = rgb(0.1, 0.2, 0.3);',replacement:'other'},
  ], [{from:0,to:known.length}]), (e: Error) => {
    assert.match(e.message,/第 2 处的 old/)
    assert.match(e.message,/rgb\(0.1,0.2,0.3\)/)
    assert.doesNotMatch(e.message,/unread/)
    return true
  })
})
