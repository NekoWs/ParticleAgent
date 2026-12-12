import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { estimatedInput, type Message } from '../src/api.ts'
import { initialMessages, modelTools, partialCode, runAgent, system } from '../src/agent.ts'
import { patch, readPage } from '../src/patch.ts'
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
  const replaceOnce = (source: string, old: string, replacement: string) => patch(source, [{ old, replacement }], [readPage(source)])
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
function harness(code = '') {
  let revision = 0
  const steps: string[] = []
  const hooks = {
    source: () => code,
    revision: () => revision,
    diagnostic: (source: string): string | undefined => source === 'bad' ? 'invalid' : undefined,
    async validate() { return { checked: 101, duration: 100 } },
    async apply(value: string) {
      code = value
      revision++
      steps.push('apply')
      return { error: value === 'bad' ? 'invalid' : undefined, count: 12, duration: 100, checked: 101 }
    },
    entry(entry: Omit<Entry,'id'>) { steps.push(entry.text) },
    preview() {}, stream(_text: string, _action: string, _code: string, _reasoning?: string) {}, usage() {},
    async capture() { return 'data:image/png;base64,xx' },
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
      case 3: return reply('', call('read', {}))
      case 4: return reply('', call('edit', { changes: [{ old: 'bad', replacement: code }] }))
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
  assert.match(String(requests[3].at(-1)?.content), /编辑器报错：invalid/)
  assert.ok(!JSON.stringify(requests[4]).includes(code))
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


test('a task can finish after twelve rounds and recover trimmed skill results', async t => {
  const { hooks, steps } = harness('粒'.repeat(4000))
  const historyModel = { ...model, context: 7000, output: 1024 }
  let count = 0
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    const { messages }: { messages: Message[] } = JSON.parse(String(init.body))
    count++
    if (count === 1 || count === 15) {
      assert.ok(!messages.some(message => message.tool_call_id === 'call_skill'))
      return reply('', call('skill', { query: '圆环' }))
    }
    if (count === 2 || count === 16) assert.match(String(messages.at(-1)?.content), /pdraw particle/)
    if (count < 16) return reply('', call('read', { column: count }))
    return reply('完成')
  })
  assert.deepEqual(await runAgent(connection, historyModel, [], user, hooks, new AbortController().signal), { wrote: false, error: '' })
  assert.equal(count, 16)
  assert.equal(steps.at(-1), '完成')
})

test('cancelling a task after twelve rounds stops any remaining tool calls', async t => {
  const { hooks, steps } = harness()
  const controller = new AbortController()
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++count === 13) controller.abort()
    return reply('', call('read', { column: count }))
  })
  await assert.rejects(runAgent(connection, model, [], user, hooks, controller.signal), { name: 'AbortError' })
  assert.equal(count, 13)
  assert.equal(steps.filter(step => step === '读取当前代码').length, 12)
})

test('stream updates distinguish active model requests from completion and tools', async t => {
  const { hooks } = harness()
  const updates: [string, string, string | undefined][] = []
  hooks.stream = (text, action, _code, reasoning) => updates.push([text, action, reasoning])
  const event = (delta: object, finish_reason: string | null = null) =>
    'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n'
  let first = true
  t.mock.method(globalThis, 'fetch', async () => {
    if (!first) return reply('完成')
    first = false
    return new Response(event({ content: '先读取' }) +
      event({ reasoning_content: '确认代码' }) +
      event({ tool_calls: [{ index: 0, ...call('read', {}) }] }, 'tool_calls') + 'data: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } })
  })
  await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.deepEqual(updates, [
    ['', '', ''],
    ['先读取', '', ''],
    ['先读取', '', '确认代码'],
    ['先读取', '读取当前代码', '确认代码'],
    ['', '', undefined],
    ['', '读取当前代码', undefined],
    ['', '', ''],
    ['完成', '', ''],
    ['', '', undefined],
  ])
})

test('diff is atomic, unique, non-overlapping and limited to the returned range', () => {
  const source = 'alpha beta gamma\n' + 'a'.repeat(3900) + 'end'
  const page = readPage(source)
  assert.equal(page.to, 17)
  assert.equal(readPage(source, 2, 3601).content, 'a'.repeat(300) + 'end')
  const change = { old: 'beta', replacement: 'gamma' }
  assert.equal(patch(source, [change, {old: 'gamma', replacement: 'beta'}], [page]), source.replace('beta gamma', 'gamma beta'))
  assert.throws(() => patch(source, [change, {old: 'end', replacement: 'stop'}], [page]), /已读范围/)
  assert.throws(() => patch(source, [change, {old: 'beta gamma', replacement: 'X'}], [page]), /重叠/)
  assert.throws(() => patch(source, [change], []), /先 read/)
  assert.throws(() => readPage(source, 4), /超出/)
})

test('write is unavailable on existing code and a simultaneous read does not authorize edit', async t => {
  const { hooks, steps } = harness('before')
  const edit = call('edit', {changes:[{old:'before',replacement:'after'}]})
  let count = 0
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const data = JSON.parse(String(init.body))
    const names = data.tools.map((t: {function:{name:string}}) => t.function.name)
    assert.ok(!names.includes('write'))
    assert.equal(names.includes('edit'), count === 2)
    switch (++count) {
      case 1: return reply('', call('write', { code: 'unsafe' }))
      case 2: return reply('', call('read', {}), edit)
      case 3:
        assert.match(data.messages.at(-1).content, /先 read/)
        return reply('', edit)
      default: return reply('完成')
    }
  })
  assert.deepEqual(await runAgent(connection, model, [], user, hooks, new AbortController().signal), { wrote:true, error:'' })
  assert.equal(hooks.source(), 'after')
  assert.equal(steps.filter(s => s === 'apply').length, 1)
})

test('an ignored failure forces one correction attempt then preserves an unverified draft', async t => {
  const { hooks, steps } = harness()
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => ++count === 1 ? reply('', call('write', {code:'bad'})) : reply('大功告成'))
  const result = await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.deepEqual(result, { wrote:true, error:'invalid' })
  assert.equal(count, 3)
  assert.ok(!steps.includes('大功告成'))
})

test('rejected whole-document writes cannot be closed out as successful', async t => {
  const { hooks, steps } = harness('before')
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => ++count === 1 ? reply('', call('write', {code:'after'})) : reply('完成'))
  const result = await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.match(result.error, /先 read/)
  assert.equal(result.wrote, false)
  assert.equal(hooks.source(), 'before')
  assert.ok(!steps.includes('完成'))
})

test('stale manual revisions or partial receipts cannot be submitted', async t => {
  for (const manual of [true, false]) {
    const { hooks, steps } = harness()
    let count = 0
    if (!manual) {
      const apply = hooks.apply
      hooks.apply = async code => ({ ...await apply(code), checked: 1 })
    }
    const mock = t.mock.method(globalThis, 'fetch', async () => {
      if (++count === 1) return reply('', call('write', {code:'good'}))
      if (manual) hooks.revision = () => 99
      return reply('完成')
    })
    const result = await runAgent(connection, model, [], user, hooks, new AbortController().signal)
    assert.match(result.error, manual ? /当前版本/ : /完整校验/)
    assert.ok(!steps.includes('完成'))
    mock.mock.restore()
  }
})
