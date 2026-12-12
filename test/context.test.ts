import test from 'node:test'
import assert from 'node:assert/strict'
import { estimatedInput, type Message } from '../src/api.ts'
import { planHistory, WorkContext } from '../src/context.ts'
import { defaultModel, type Entry } from '../src/types.ts'

const base: Message[] = [{role:'system',content:'固定提示'}, {role:'user',content:'按上一轮要求继续'}]
const model = defaultModel('example')
function entries(n: number): Entry[] {
  return Array.from({length:n}, (_,i): Entry[] => [
    {id:'u'+i, role:'user', text:i === 0 ? '最初目标。' + '字'.repeat(200) + '。必须保持 9 秒循环。' + '字'.repeat(200) : '请求' + i, images:['old-image']},
    {id:'s'+i, role:'assistant', text:'准备开始' + i, reasoning:'old-reasoning'},
    {id:'a'+i, role:'action', text:'操作' + i, detail:'old-tool-result'},
    {id:'r'+i, role:'assistant', text:'结果' + i + '粒'.repeat(900) + '全文结束' + i },
  ]).flat()
}
const noEvictions = () => assert.fail('unexpected tool eviction')
const plain = (history: Entry[]): Message[] => history.flatMap(({role,text}) =>
  role === 'user' || role === 'assistant' ? [{ role, content:text }] : [])

test('short conversations retain complete turns and exclude internal data', () => {
  const history = entries(5)
  const result = new WorkContext(history).pack(base, [], [], model, 1.3, noEvictions)
  assert.equal(result.compressedTurns,0)
  assert.deepEqual(result.messages,[base[0],...plain(history),base[1]])
})

test('long history keeps recent multi-message turns verbatim with a reusable older digest', () => {
  const history = entries(30)
  const original = structuredClone(history)
  const packed = new WorkContext(history).pack(base, [], [], model, 1.3, noEvictions)
  assert.equal(packed.compressedTurns,27)
  assert.equal(packed.messages[0],base[0])
  assert.equal(packed.messages[1].role,'user')
  assert.match(String(packed.messages[1].content), /最初目标.*必须保持 9 秒循环/)
  assert.deepEqual(packed.messages.slice(2), [...plain(history.slice(-12)),base[1]])
  assert.doesNotMatch(JSON.stringify(packed.messages), /old-image|old-reasoning|old-tool-result/)
  assert.ok(estimatedInput(packed.messages,[]) < estimatedInput(plain(history),[]) / 4)
  assert.deepEqual(history, original)
  for (const size of [31,32]) {
    const next = new WorkContext(entries(size)).pack(base, [], [], model, 1.3, noEvictions)
    assert.deepEqual(next.messages.slice(0,packed.messages.length-1),packed.messages.slice(0,-1))
  }
})

test('a huge response cannot hide the most recent correction behind earlier instructions', () => {
  const history: Entry[] = [
    {id:'u',role:'user',text:'保留蓝色'.repeat(8)}, {id:'a',role:'assistant',text:'确认蓝色'.repeat(6)},
    {id:'b',role:'user',text:'取消蓝色，改为紫色。'}, {id:'c',role:'assistant',text:'粒'.repeat(1000)},
  ]
  const packed = planHistory(history).pack(300,96)
  assert.match(String(packed.messages[0].content),/取消蓝色，改为紫色/)
  assert.ok(estimatedInput(packed.messages,[]) - 2 <= 96)
})

function makeRounds(count:number, size:number): Message[][] {
  return Array.from({ length:count }, (_,i) => [
    {role:'assistant',content:'步骤'+i,tool_calls:[{id:'r'+i,type:'function',function:{name:'read',arguments:'{}'}}]},
    {role:'tool',tool_call_id:'r'+i,content:'原文'+i + '粒'.repeat(size)},
  ])
}

test('compaction evicts complete tool pairs, revokes reads, and forgets notes on revision change', () => {
  const ctx = new WorkContext([])
  const rounds = makeRounds(8,500)
  const dropped: Message[][] = []
  const original = rounds.slice()
  const small = {...model,context:4096,output:1024}
  const result = ctx.pack(base,[],rounds,small,1.3,r => dropped.push(r))
  assert.ok(dropped.length >= 4 && rounds.length >= 2)
  assert.equal(result.compressedRounds,dropped.length)
  assert.deepEqual(dropped.concat(rounds),original)
  assert.deepEqual(result.messages.slice(-rounds.length * 2),rounds.flat())
  assert.equal(result.messages.findLast(m => m.role === 'user'),base[1])
  assert.doesNotMatch(JSON.stringify(result.messages),/原文0|r0/)
  assert.match(String(result.messages[1].content),/本次操作摘录/)
  assert.ok(estimatedInput(result.messages,[]) * 1.3 + small.output <= small.context)
  ctx.reset()
  const clean = ctx.pack(base,[],[],small,1.3,noEvictions)
  assert.equal(clean.compressedRounds,0)
  assert.deepEqual(clean.messages,base)
})

test('oversize latest tools leave a recovery instruction and never a live read permission', () => {
  const ctx = new WorkContext([])
  const rounds = makeRounds(1,800)
  const dropped: Message[][] = []
  const result = ctx.pack(base,[],rounds,{...model,context:600,output:200},1.3,r => dropped.push(r))
  assert.equal(rounds.length,0)
  assert.equal(dropped.length,1)
  assert.match(String(result.messages.at(-1)?.content),/read 已失效/)
  assert.ok(estimatedInput(result.messages,[]) * 1.3 + 128 <= 600)
  assert.doesNotMatch(JSON.stringify(result.messages),/原文0|tool_call/)
})

test('a huge prior reply does not evict otherwise affordable concurrent reads', () => {
  const ctx = new WorkContext([
    {id:'u',role:'user',text:'只改颜色，保留原曲线'},
    {id:'a',role:'assistant',text:'字'.repeat(30000)},
  ])
  const rounds = makeRounds(2, 550)
  const small = {...model,context:4096,output:1024}
  const packed = ctx.pack(base,[],rounds,small,1.3,noEvictions)
  assert.equal(packed.compressedTurns,1)
  assert.match(String(packed.messages[1].content),/保留原曲线/)
  assert.equal(rounds.length,2)
  assert.ok(estimatedInput(packed.messages,[]) * 1.3 + small.output <= small.context)
})
