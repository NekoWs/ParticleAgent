import test from 'node:test'
import assert from 'node:assert/strict'
import { ViewerBridge } from '../src/bridge.ts'
import type { ViewerCommand, ViewerEvent } from '../src/viewer-protocol.ts'

test('a verification queued before iframe readiness retains its flag and cannot apply stale diagnostics', async () => {
  const origin = 'https://example.invalid'
  const events = new EventTarget()
  const sent: ViewerCommand[] = []
  const target = { postMessage(command: ViewerCommand, to: string) {
    assert.equal(to, origin)
    sent.push(command)
  } }
  const receive = (data: ViewerEvent) => events.dispatchEvent(Object.assign(new Event('message'), { data, origin, source: target }))
  const bridge = new ViewerBridge()
  Object.assign(globalThis, { window: events, location: { origin } })
  try {
    bridge.attach({contentWindow: target} as unknown as HTMLIFrameElement)
    const pending = bridge.validate('a', false)
    assert.equal(sent.length, 0)
    receive({type:'ready'})
    assert.deepEqual(sent.at(-1), { type:'load', source:'a', id:1, reset:false, verify:true })
    const next = bridge.validate('b', false)
    assert.match((await pending).error!, /取消/)
    receive({type:'loaded', id:1, duration:1, count:0, error:'obsolete'})
    receive({type:'state', id:1, tick:1, duration:1, count:0, fps:60, mode:'cpu', playing:false, error:'obsolete'})
    assert.equal(bridge.diagnostic('b'), undefined)
    receive({type:'loaded', id:2, duration:100, checked:1, count:15})
    assert.match((await next).error!, /完整校验/)
    const last = bridge.validate('c', false)
    receive({type:'loaded', id:3, duration:100, checked:3, count:0, error:'tick 2 · NaN'})
    assert.equal((await last).error, 'tick 2 · NaN')
    assert.equal(bridge.diagnostic('c'), 'tick 2 · NaN')
    await assert.rejects(bridge.capture(true, 'c'), /未能正常预览/)
    bridge.show('fixed')
    assert.equal(bridge.diagnostic('fixed'), undefined)
    await assert.rejects(bridge.capture(true, 'old'), /未能正常预览/)
    const capture = bridge.capture(true, 'fixed')
    assert.deepEqual(sent.at(-1), {type:'capture', id:5, timeline:true})
    bridge.show('new')
    receive({type:'capture', id:5, image:'stale'})
    await assert.rejects(capture, /截图已丢弃/)
    const controller = new AbortController()
    const pendingStrip = bridge.filmstrip({frames:30}, 'new', controller.signal)
    assert.deepEqual(sent.at(-1), {type:'capture', id:7, frames:30})
    controller.abort()
    await assert.rejects(pendingStrip, {name:'AbortError'})
    assert.deepEqual(sent.at(-1), {type:'cancelCapture',id:7})
    const incomplete = bridge.filmstrip({frames:2}, 'new')
    receive({type:'capture',id:8,images:['data:image/jpeg;base64,ok'],times:[0]})
    await assert.rejects(incomplete, /不完整/)
    const view = { camera: [1,2,3,0,0,0,38] as const, tick: 0 }
    bridge.show('shared', true, view)
    assert.deepEqual(sent.at(-1), {type:'load', source:'shared', id:9, reset:true, ...view})
    assert.equal(bridge.shareVersion('shared'), undefined)
    receive({type:'state', id:9, tick:0, duration:10, count:2, fps:60, mode:'cpu', playing:false, shareable:true})
    assert.equal(bridge.shareVersion('shared'), 9)
    assert.equal(bridge.shareVersion('unsaved edit'), undefined)
    const size = { width:960, height:540 }
    const sharing = bridge.share(9, size, true, new AbortController().signal)
    assert.deepEqual(sent.at(-1), {type:'share', id:10, version:9, size, visualCode:true})
    bridge.show('newer')
    receive({type:'share', id:10, image:{...size, blob:new Blob(), omittedVisualCode:false}})
    await assert.rejects(sharing, /截图已丢弃/)
    const inspection = bridge.filmstrip({frames:1, inspect:true, start:2}, 'newer')
    assert.deepEqual(sent.at(-1), {type:'capture',id:12,frames:1,inspect:true,start:2})
    receive({type:'capture',id:12,images:['data:image/jpeg;base64,one'],times:[2],view:'pose'})
    assert.equal((await inspection).view,'pose')
    const old = bridge.filmstrip({frames:2,sampleTimes:[1,3]}, 'newer')
    assert.deepEqual(sent.at(-1), {type:'capture',id:13,frames:2,sampleTimes:[1,3]})
    bridge.show('changed')
    receive({type:'capture',id:13,images:['data:image/jpeg;base64,old'],times:[1,3]})
    await assert.rejects(old, /截图已丢弃/)
  } finally {
    bridge.attach(null)
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'location')
  }
})
