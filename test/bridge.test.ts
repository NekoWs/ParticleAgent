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
    bridge.show('fixed')
    assert.equal(bridge.diagnostic('fixed'), undefined)
  } finally {
    bridge.attach(null)
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'location')
  }
})
