import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { estimatedInput, type Message } from '../src/api.ts'
import { initialMessages, modelTools, partialCode, replaceOnce, runAgent, system } from '../src/agent.ts'
import { parseSkill } from '../src/skill.ts'
import { defaultModel, type Entry } from '../src/types.ts'

const model = defaultModel('example')
const user: Entry = { id: '1', role: 'user', text: '写一个蓝色圆环。' }
const connection = { baseUrl: 'https://example.invalid', apiKey: '' }
const skill = readFileSync(new URL('../assets/Design-Particle-VFX-v5.1.zip', import.meta.url))
const files = parseSkill(skill)
const tools = modelTools(false)

test('small first request and bounded history, no full skill or historical images in the prompt', () => {
  const first = initialMessages([], user, '', model, tools)
  const cost = estimatedInput(first, tools)
  const full = estimatedInput([{ role: 'system', content: system + files.find(f => f.path === 'SKILL.md')!.content }, first[1]], tools)
  assert.ok(cost < 450 && cost < full * .1)
  assert.ok(system.length < 180)
  const old = Array.from({length: 80}, (_,i): Entry => ({ role: i%2 ? 'assistant' : 'user', id: String(i),
    text: 'a'.repeat(3000), images: ['previous-image'] }))
  const context = initialMessages(old, user, 'x'.repeat(9000), model, tools)
  assert.ok(context.length <= 8)
  assert.ok(!JSON.stringify(context).includes('previous-image'))
  assert.equal(context[0].content, system)
  assert.throws(() => initialMessages([], { ...user, images:['image'] }, '', model, tools), /图片/)
  assert.equal(modelTools(false).some(t => t.function.name === 'snapshot'), false)
  assert.equal(modelTools(true).some(t => t.function.name === 'snapshot'), true)
})

test('literal, unique edit and streaming JSON preview', () => {
  assert.equal(replaceOnce('abc', 'b', '$&'), 'a$&c')
  assert.throws(() => replaceOnce('aaba', 'a', 'b'), /多处/)
  assert.throws(() => replaceOnce('aaba', 'c', 'z'), /未找到/)
  assert.equal(partialCode('{"code":"one\\ntwo'), 'one\ntwo')
  assert.equal(partialCode(JSON.stringify({ code: 'line "text"' })), 'line "text"')
})

function call(name: string, args: object) {
  return { id: 'call_' + name, type: 'function', function: { name, arguments: JSON.stringify(args) } }
}
function reply(content: string, ...calls: ReturnType<typeof call>[]) {
  return Response.json({ choices: [{ message: { content, tool_calls: calls }, finish_reason: calls.length ? 'tool_calls' : 'stop' }] })
}
function harness() {
  let code = 'before'
  const steps: string[] = []
  const hooks = {
    source: () => code,
    async apply(value: string) {
      code = value
      steps.push('apply')
      return { error: value === 'bad' ? 'invalid' : undefined, count: 12, duration: 100 }
    },
    entry(entry: Omit<Entry,'id'>) { steps.push(entry.text) },
    preview() {}, stream() {}, usage() {}, async capture() { return 'data:image/png;base64,xx' },
  }
  return { hooks, steps }
}

test('look up a keyword, respond before write, recover from PV errors, end with a compact submission', async t => {
  const { hooks, steps } = harness()
  const code = 'new'.repeat(310)
  const requests: Message[][] = []
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    const request = JSON.parse(String(init.body))
    requests.push(request.messages)
    switch (requests.length) {
      case 1: return reply('先查语法', call('skill', { query: '圆环', start: 1 }))
      case 2: return reply('', call('write', { code: 'bad' }))
      case 3: return reply('', call('write', { code }))
      default: return reply('完成')
    }
  })
  const result = await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.deepEqual(result, {wrote:true, error:''})
  assert.equal(hooks.source(), code)
  assert.ok(steps.indexOf('先查语法') < steps.indexOf('apply'))
  assert.equal(steps.at(-1), '完成')
  assert.match(String(requests[1].at(-1)?.content), /pdraw particle/)
  assert.match(String(requests[2].at(-1)?.content), /invalid/)
  assert.ok(!JSON.stringify(requests[3]).includes(code))
})

test('a late response cannot overwrite an intervening manual edit', async t => {
  const { hooks, steps } = harness()
  let first = true
  t.mock.method(globalThis, 'fetch', async () => {
    if (!first) return reply('需要重新读取')
    first = false
    hooks.source = () => 'manual'
    return reply('', call('write', { code: 'late' }))
  })
  await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.ok(!steps.includes('apply'))
})

test('repeat guard bounds unproductive calls', async t => {
  const { hooks } = harness()
  const fetch = t.mock.method(globalThis, 'fetch', async () => reply('', call('read',{})))
  await assert.rejects(runAgent(connection, model, [], user, hooks, new AbortController().signal), /重复/)
  assert.equal(fetch.mock.callCount(), 3)
})
