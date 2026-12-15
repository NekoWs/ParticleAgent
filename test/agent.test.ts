import type { FilmstripOptions } from '../src/viewer-protocol.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { estimatedInput, type Message } from '../src/api.ts'
import { initialMessages, modelTools, partialCode, runAgent, system } from '../src/agent.ts'
import { designBrief, syntaxBrief } from '../src/design.ts'
import { unwrapDocument, explainIssue } from '../src/diagnostics.ts'
import { patch, readPage } from '../src/patch.ts'
import { parseSkill, skillArchive } from '../src/skill.ts'
import { cacheSummary, defaultModel, restoreSettings, type Entry } from '../src/types.ts'

const model = { ...defaultModel('example'), vision:false }
const user: Entry = { id: '1', role: 'user', text: '写一个蓝色圆环。' }
const connection = { baseUrl: 'https://example.invalid', apiKey: '' }
const skill = readFileSync(skillArchive())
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
  assert.equal(context.length, 11)
  assert.equal(context[1].role, 'user')
  assert.match(String(context[1].content), /早期对话摘录/)
  assert.equal(context[2].content, old.at(-8)?.text)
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
    async filmstrip({ frames }: {frames:number;start?:number;end?:number}) { return { images:['page-1','page-2'], times:Array.from({length:frames},(_,i)=>i) } },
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

test('locating text in a long file only authorizes the returned page and preserves unicode', () => {
  const source = 'top\n' + '🪐'.repeat(5000) + 'focus\nend'
  const page = readPage(source, 1, 1, 31, 'focus')
  assert.match(page.content, /第 2 行.*\n.*focus/)
  assert.doesNotMatch(page.content, /[\uD800-\uDFFF]/u)
  assert.equal(patch(source, [{old:'focus', replacement:'star'}], [page]), source.replace('focus','star'))
  assert.throws(() => patch(source, [{old:'top', replacement:'bad'}], [page]), /范围/)
  assert.throws(() => readPage(source, 1, 1, 4, 'focus'), /缩短/)
  assert.throws(() => readPage(source, 2, 2), /切断/)
})

test('anchor edits require complete coverage, order, uniqueness and no overlaps', () => {
  const doc = 'head\nmiddle\ntail\nmore'
  const changes = [{old:'head', through:'tail', replacement:'ok'}]
  assert.equal(patch(doc, changes, [{from:0,to:5},{from:5,to:16}]), 'ok\nmore')
  assert.throws(() => patch(doc, changes, [{from:0,to:4},{from:5,to:16}]), /范围/)
  assert.throws(() => patch(doc, [{...changes[0],through:'l'}],[readPage(doc)]), /多处/)
  assert.throws(() => patch(doc, [{...changes[0],old:'more'}],[readPage(doc)]), /之后/)
  assert.throws(() => patch(doc, [...changes,{old:'middle',replacement:'x'}],[readPage(doc)]), /重叠/)
})

test('multiple edits are one atomic operation, repeated validation reuses the verified revision', async t => {
  const { hooks, steps } = harness('red green')
  const validate = t.mock.method(hooks, 'validate')
  let count = 0
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body))
    switch (++count) {
      case 1: return reply('', call('read', {}))
      case 2: return reply('', call('edit', {changes:[{old:'red',replacement:'cyan'}]}),
        {...call('edit', {changes:[{old:'green',replacement:'blue'}]}), id:'second'}, call('validate',{}))
      default:
        assert.deepEqual(messages.filter((m: Message) => m.role === 'tool').map((m: Message) => m.tool_call_id),
          ['call_edit','second','call_validate'])
        return reply('完成')
    }
  })
  assert.deepEqual(await runAgent(connection, model, [], user, hooks, new AbortController().signal), {wrote:true,error:''})
  assert.equal(hooks.source(), 'cyan blue')
  assert.equal(steps.filter(x=>x==='apply').length, 1)
  assert.equal(validate.mock.callCount(), 0)
})

test('a validation of unchanged text cannot disguise a rejected batch of edits', async t => {
  const { hooks, steps } = harness('before')
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => {
    switch (++count) {
      case 1: return reply('', call('read',{}))
      case 2: return reply('', call('edit',{changes:[{old:'before',replacement:'partial'}]}),
        {...call('edit',{changes:[{old:'missing',replacement:'x'}]}),id:'second'})
      case 3: return reply('', call('validate',{}))
      default: return reply('完成')
    }
  })
  const result = await runAgent(connection, model, [], user, hooks, new AbortController().signal)
  assert.match(result.error, /未找到/)
  assert.equal(hooks.source(),'before')
  assert.ok(!steps.includes('完成'))
})

test('alternating requests on the same version stop without rechecking the same timeline', async t => {
  const { hooks } = harness('x')
  const validate = t.mock.method(hooks, 'validate')
  let count = 0
  t.mock.method(globalThis,'fetch',async () => ++count > 7 ? reply('unexpected') : reply('',call(count%2 ? 'read':'validate',{})))
  await assert.rejects(runAgent(connection, model, [], user, hooks, new AbortController().signal), /重复/)
  assert.equal(count, 6)
  assert.equal(validate.mock.callCount(), 1)
})

test('abnormal and truncated responses cannot execute a write, one shorter retry can succeed', async t => {
  for (const finish of ['length', 'content_filter']) {
    const { hooks, steps } = harness()
    let count = 0
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      if (++count === 1) return Response.json({choices:[{finish_reason:finish,message:{content:'',tool_calls:[call('write',{code:'partial'})]}}]})
      if (count === 2) return reply('',call('write',{code:'complete'}))
      return reply('完成')
    })
    const run = runAgent(connection, model, [], user, hooks, new AbortController().signal)
    if (finish === 'length') {
      assert.equal((await run).error, '')
      assert.equal(hooks.source(), 'complete')
      assert.equal(steps.filter(x=>x==='apply').length, 1)
    } else {
      await assert.rejects(run,/content_filter/)
      assert.equal(hooks.source(),'')
    }
    fetch.mock.restore()
  }
})

test('small contexts receive a readable first page with output space reserved', async t => {
  const { hooks } = harness('粒'.repeat(3600))
  let count = 0
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    if (++count === 1) return reply('',call('read',{}))
    const body = JSON.parse(String(init.body))
    assert.match(body.messages.at(-1).content, /继续 read/)
    assert.ok(body.max_tokens >= 128)
    return reply('已阅读')
  })
  const result = await runAgent(connection, {...model,context:4096,output:1024}, [], {...user,text:'只读代码'}, hooks, new AbortController().signal)
  assert.equal(result.error,'')
  assert.equal(count, 2)
})

test('high defaults apply to new and previously unset models without overriding provider choices', () => {
  const blank = {...model,effort:''}
  const saved = {...connection, local:false, current:model.id, models:[blank,{...blank,effort:'low'},
    {...blank,effort:'custom'}, {...blank,effortField:'options.effort'}]}
  assert.equal(defaultModel('new').effort,'high')
  assert.deepEqual(restoreSettings(saved).models.map(m=>m.effort),['high','low','custom',''])
  assert.equal(restoreSettings({...saved,effortVersion:1}).models[0].effort,'')
})

test('usage weights cache hits by reported input and distinguishes zero from missing', () => {
  assert.deepEqual(cacheSummary([{input:200,cached:0}]), {reported:0,cached:0,uncached:0,rate:undefined})
  assert.deepEqual(cacheSummary([
    {input:500, cached:0, cacheReported:true},
    {input:1500, cached:1000, cacheReported:true},
    {input:500, cached:0, cacheReported:false},
    {input:0, cached:100},
  ]), {reported:2,cached:1000,uncached:1000,rate:.5})
})

test('tools and messages keep stable prefixes until the document changes', async t => {
  const { hooks } = harness('bad')
  const requests: {messages:Message[], tools:unknown[]}[] = []
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const request = JSON.parse(String(init.body))
    requests.push(request)
    switch (requests.length) {
      case 1: return reply('',call('read',{}))
      case 2: return reply('',call('edit',{changes:[{old:'bad',replacement:'fixed'}]}))
      default: return reply('已修复')
    }
  })
  const result = await runAgent(connection, model, [], {...user,text:'排错'}, hooks, new AbortController().signal)
  assert.equal(result.error,'')
  const [first, second, third] = requests
  assert.deepEqual(first.tools,second.tools.slice(0,first.tools.length))
  assert.deepEqual(first.messages,second.messages.slice(0,first.messages.length))
  assert.deepEqual(first.tools,third.tools)
  assert.ok(!JSON.stringify(third).includes('编辑器报错：invalid'))
})

test('brief respects artistic constraints without giving editing or Q&A tasks a visual template', () => {
  assert.equal(designBrief('修复当前报错',true),'')
  assert.equal(designBrief('只把特效的采样改成 96',true),'')
  assert.equal(designBrief('请查技能，不用改代码。',false),'')
  assert.match(designBrief('原版篝火青烟',false),/glow none/)
  assert.match(syntaxBrief('原版粒子'),/emitter.*look.*glow none/)
  assert.doesNotMatch(designBrief('极简平面单线',false),/立体|厚度|暗部/)
  const object = designBrief('设计一座立体雕塑',false)
  assert.match(object,/剪影/)
  assert.match(object,/锚点/)
  assert.match(designBrief('星轨无缝循环',false),/首尾/)
  assert.doesNotMatch(designBrief('自由创作',false),/蓝紫|圆环|螺旋|球面|花瓣/)
})

test('generated files recover command wrappers, while parser errors provide local syntax hints', () => {
  for (const prefix of ['compose','particle compose','pdraw particle compose'])
    assert.equal(unwrapDocument(prefix + ' mist at ~ ~ ~ {}'),'pdraw particle compose mist at ~ ~ ~ {}')
  assert.equal(unwrapDocument('# compose fx at ~ ~ ~'), '# compose fx at ~ ~ ~')
  const source = 'pdraw particle compose mist at ~ ~ ~ {\n  repeat 3 as p {\n    life 20;\n  }\n}'
  assert.match(explainIssue(source,'第 3 行，第 5 列：需要 draw'),/最外层/)
  assert.match(explainIssue('radius 2','第 1 行，第 8 列：需要 ('),/radius \(2\)/)
  assert.equal(explainIssue(source,'NaN 18720 · tick 0'),'NaN 18720 · tick 0')
})

test('new files can repair scalar radii and misplaced lifetime without changing literal edits', () => {
  const raw = 'particle compose ring at ~ ~1 ~ { draw circle plane xz radius 2 render ribbon samples 96 { look { glow additive; } } } life 100;'
  const code = unwrapDocument(raw)
  assert.match(code, /^pdraw particle compose ring/)
  assert.match(code, /radius \(2\) render/)
  assert.match(code, /life 100; }$/)
  assert.equal(unwrapDocument(code), code)
  assert.equal(patch('old',[{old:'old',replacement:raw}],[readPage('old')]),raw)
  assert.equal(unwrapDocument('# ' + raw), '# ' + raw)
})

test('filmstrip is vision-only, validates duration parameters and sends every page exactly once', async t => {
  const { hooks } = harness('effect')
  const filmstrip = t.mock.method(hooks,'filmstrip')
  let step = 0
  t.mock.method(globalThis,'fetch',async (_url: URL, init: RequestInit) => {
    const {messages} = JSON.parse(String(init.body))
    switch (++step) {
      case 1: return reply('',call('snapshot',{frames:31}))
      case 2:
        assert.match(messages.at(-1).content, /整数/)
        return reply('',call('snapshot',{frames:3,start:4,end:1}))
      case 3:
        assert.match(messages.at(-1).content, /起止时间/)
        return reply('',call('snapshot',{timeline:true}))
      default:
        assert.equal(messages.at(-1).role,'user')
        assert.deepEqual(messages.at(-1).content.map((part:{image_url:{url:string}})=>part.image_url.url),['page-1','page-2'])
        return reply('已看完')
    }
  })
  await runAgent(connection,{...model,vision:true,filmstripFrames:10},[],user,hooks,new AbortController().signal)
  assert.equal(filmstrip.mock.callCount(),1)
  assert.equal(filmstrip.mock.calls[0].arguments[0].frames,10)
})

test('a model without image support cannot trigger capture by inventing a tool call', async t => {
  const { hooks } = harness('effect')
  const capture = t.mock.method(hooks,'capture')
  const filmstrip = t.mock.method(hooks,'filmstrip')
  let step = 0
  t.mock.method(globalThis,'fetch',async () => ++step === 1 ? reply('',call('snapshot',{frames:10})) : reply('不支持图片'))
  await runAgent(connection,model,[],user,hooks,new AbortController().signal)
  assert.equal(capture.mock.callCount()+filmstrip.mock.callCount(),0)
})

test('long tasks retire screenshots after one observation without losing the tool response', async t => {
  const {hooks} = harness('abc')
  let step = 0
  t.mock.method(globalThis,'fetch',async (_url: URL, init: RequestInit) => {
    const {messages} = JSON.parse(String(init.body))
    if (++step === 1) return reply('', call('snapshot',{}))
    if (step === 2) {
      assert.match(JSON.stringify(messages),/data:image\/png/)
      return reply('', call('read',{}))
    }
    assert.doesNotMatch(JSON.stringify(messages),/data:image\/png/)
    assert.match(JSON.stringify(messages),/当前预览帧/)
    return reply('完成')
  })
  await runAgent(connection, defaultModel('example'), [], user, hooks, new AbortController().signal)
  assert.equal(step,3)
})

test('the agent reduces max_tokens before truncating a recent turn or current request', async t => {
  const {hooks} = harness()
  const large = '字'.repeat(55000) + '保留末尾'
  const history: Entry[] = [{id:'a',role:'user',text:large},{id:'b',role:'assistant',text:'知道了'}]
  t.mock.method(globalThis,'fetch',async (_url: URL, init: RequestInit) => {
    const {messages,tools,max_tokens} = JSON.parse(String(init.body))
    assert.equal(messages[1].content,large)
    assert.equal(messages.at(-1).content,'只解释上轮要求')
    assert.ok(max_tokens < model.output && max_tokens > 128)
    assert.ok(max_tokens + Math.ceil(estimatedInput(messages,tools)*1.3) <= model.context)
    return reply('完成')
  })
  await runAgent(connection, model, history, {...user,text:'只解释上轮要求'}, hooks, new AbortController().signal)
})

test('an evicted read cannot authorize an edit even with a newer read on the same revision', async t => {
  const source = 'UNIQUE' + 'a'.repeat(15000)
  const {hooks} = harness(source)
  const compressed: number[] = []
  let step = 0
  t.mock.method(globalThis,'fetch',async (_url: URL, init: RequestInit) => {
    const {messages,tools} = JSON.parse(String(init.body))
    if (++step <= 4) return reply('',call('read',{column:(step-1)*3600+1}))
    if (step === 5) {
      assert.doesNotMatch(JSON.stringify(messages),/UNIQUE/)
      assert.ok(tools.some((tool:{function:{name:string}}) => tool.function.name === 'edit'))
      return reply('',call('edit',{changes:[{old:'UNIQUE',replacement:'changed'}]}))
    }
    if (step === 6) {
      assert.match(messages.at(-1).content,/超出已读范围/)
      return reply('',call('read',{column:1}))
    }
    if (step === 7) return reply('',call('edit',{changes:[{old:'UNIQUE',replacement:'changed'}]}))
    return reply('完成')
  })
  const result = await runAgent(connection, {...model,context:4800,output:1024}, [], {...user,text:'只改首行'},
    {...hooks, usage(value) { compressed.push(value.compressedRounds ?? 0) }}, new AbortController().signal)
  assert.equal(step,8)
  assert.ok(compressed[4] > 0)
  assert.equal(compressed.at(-1),0)
  assert.deepEqual(result,{wrote:true,error:''})
  assert.equal(hooks.source(),source.replace('UNIQUE','changed'))
})

const brief: Entry = { ...user, text: '制作一场立体机械神庙特效' }
const plan = () => call('plan', { concept:'齿轮神庙', structure:'柱子承重', beats:'从地面逐级升起' })

test('studio keeps current evidence through reads and drops it after a grounded edit', async t => {
  const { hooks, steps } = harness()
  const document = 'unique_draft ' + 'color '.repeat(2240)
  const requests: {messages:Message[], tools?:ReturnType<typeof modelTools>}[] = []
  const frame = 'data:image/png;base64,reference'
  let usage = 0
  hooks.usage = () => { usage++ }
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    const request = JSON.parse(String(init.body))
    requests.push(request)
    switch (requests.length) {
      case 1: return reply('构思', plan(), call('write', {code:'premature'}))
      case 2: return Response.json({usage:{prompt_tokens:49000,completion_tokens:1200},
        choices:[{message:{content:'',tool_calls:[call('write',{code:document})]},finish_reason:'tool_calls'}]})
      case 3: return reply('FIX 1.5 秒柱顶亮度过高')
      case 4: return reply('先提交')
      case 5: return reply('', call('read', {}))
      case 6: return reply('', call('skill', {query:'look alpha'}))
      case 7: return reply('', call('skill', {query:'circle syntax'}))
      case 8: return reply('', call('edit', {changes:[{old:'unique_draft',replacement:'better'}]}))
      case 9: return reply('PASS 柱顶已可辨识')
      default: return reply('修订完毕')
    }
  })
  const result = await runAgent(connection, {...model,vision:true,filmstripFrames:11}, [], {...brief,images:[frame]}, hooks, new AbortController().signal)
  assert.deepEqual(result,{wrote:true,error:''})
  assert.equal(usage,10)
  assert.equal(steps.filter(s => s === 'apply').length,2)
  assert.equal(steps.at(-1),'修订完毕')
  assert.deepEqual(requests[0].tools!.map(t => t.function.name),['plan'])
  assert.match(JSON.stringify(requests[1].messages), /齿轮神庙/)
  assert.equal(requests[2].tools,undefined)
  const review = JSON.stringify(requests[2].messages)
  assert.ok(review.includes(frame) && review.includes('page-2') && review.includes('10.00'))
  assert.ok(!review.includes('unique_draft'))
  assert.match(JSON.stringify(requests[3].messages), /FIX.*page-1/)
  assert.match(JSON.stringify(requests[4].messages), /page-1/)
  assert.match(JSON.stringify(requests[7].messages), /page-1/)
  assert.doesNotMatch(JSON.stringify(requests[9].messages), /page-1/)
  assert.ok(requests[7].tools!.some(t => t.function.name === 'edit'))
  assert.match(JSON.stringify(requests[7].messages),/unique_draft/)
  assert.match(hooks.source(),/^better /)
})

test('studio on a starter project keeps read before edit, handles invalid plans and reviews without images', async t => {
  const { hooks } = harness('starter')
  const requests: any[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    requests.push(JSON.parse(String(init.body)))
    switch (requests.length) {
      case 1: return reply('',call('plan',{concept:'incomplete'}))
      case 2: return reply('',plan())
      case 3: return reply('',call('read',{}))
      case 4: return reply('',call('edit',{changes:[{old:'starter',replacement:'complete'}]}))
      case 5: return reply('PASS 时间正常')
      default: return reply('完成')
    }
  })
  const result = await runAgent(connection,model,[],{...brief,text:'做一座悬浮的机械沙漏，金砂倒流，最后整座沙漏碎裂。'},hooks,new AbortController().signal,'studio')
  assert.ok(result.wrote && !result.error)
  assert.equal(hooks.source(),'complete')
  assert.equal(requests[1].tools[0].function.name,'plan')
  assert.match(requests[2].messages.at(-1).content,/read.*edit/)
  assert.equal(requests[2].tools.some((t: any) => t.function.name === 'write'),false)
  assert.match(requests[4].messages.at(-1).content,/无图片/)
})

test('aborted and stale independent reviews cannot approve a draft', async t => {
  for (const abort of [true,false]) {
    const { hooks, steps } = harness()
    const controller = new AbortController()
    let calls = 0
    const fetch = t.mock.method(globalThis, 'fetch', async (url: URL) => {
      if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
      if (++calls === 1) return reply('',plan())
      if (calls === 2) return reply('',call('write',{code:'draft'}))
      if (abort) controller.abort()
      else await hooks.apply('manual')
      return reply('PASS')
    })
    await assert.rejects(runAgent(connection,model,[],brief,hooks,controller.signal))
    assert.equal(calls,3)
    assert.ok(!steps.includes('审阅时间轴'))
    assert.equal(hooks.source(),abort?'draft':'manual')
    fetch.mock.restore()
  }
})

test('failed capture and reviewer errors preserve verified results without false visual claims', async t => {
  const {hooks,steps} = harness()
  hooks.filmstrip = async () => { throw new Error('no canvas') }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    if (++calls === 1) return reply('',plan())
    if (calls === 2) return reply('',call('write',{code:'draft'}))
    if (calls === 3) return reply('')
    assert.match(JSON.parse(String(init.body)).messages.at(-1).content,/审片未完成/)
    return reply('只能确认时间轴')
  })
  assert.deepEqual(await runAgent(connection,{...model,vision:true},[],brief,hooks,new AbortController().signal), {wrote:true,error:''})
  assert.equal(steps.at(-1),'只能确认时间轴')
})

test('new draft normalization preserves comments, quoted material, and expression-valued fields', () => {
  const code = '# header\ncompose fx at ~ ~ ~ {\n  # part }\n  /* {\n  # inside\n  } */\n  look {\n  size = .1;\n  size = x;\n  texture "sheet#4";\n  }\n}\n# end'
  assert.equal(unwrapDocument(code), code.replace('compose','pdraw particle compose').replace('# part }','/* part } */').replace('size = .1;', 'size .1;'))
  const valid = 'pdraw particle compose scaled at ~ ~2 ~ { let size = 1; draw circle plane xz radius (size) render points samples 16 { look { let size = 0.5; size 0.1; } } life 20; }'
  assert.equal(unwrapDocument(valid), valid)
  assert.equal(unwrapDocument(valid.replace('size 0.1;', 'size = 0.1;')), valid)
  assert.match(explainIssue('    pos = a;', '第 1 行，第 5 列：需要 let/color/alpha'), /draw curve/)
})

test('after three independent critiques the author sees only the latest filmstrip, with no extra judge or hard round cap', async t => {
  const {hooks} = harness()
  let captures = 0
  let judges = 0
  let authors = 0
  hooks.filmstrip = async () => ({ images:['sheet-'+ ++captures], times:[0.2, 1, 4.2] })
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    const {tools,messages} = JSON.parse(String(init.body))
    if (!tools) return reply('FIX 增强对比度' + ++judges)
    if (++authors === 1) return reply('',plan())
    if (authors === 2) return reply('',call('write',{code:'v1'}))
    if (authors === 9) {
      const text = JSON.stringify(messages)
      assert.match(text,/增强对比度3/)
      assert.match(text,/sheet-4/)
      assert.doesNotMatch(text,/sheet-3/)
    }
    if (authors === 11) {
      assert.match(JSON.stringify(messages),/sheet-5/)
      assert.doesNotMatch(JSON.stringify(messages),/sheet-4|增强对比度3/)
      return reply('已确认改动')
    }
    if (authors % 2) return reply('',call('read',{}))
    const n = authors / 2
    return reply('',call('edit',{changes:[{old:'v'+(n-1),replacement:'v'+n}]}))
  })
  const result = await runAgent(connection,{...model,vision:true},[],brief,hooks,new AbortController().signal)
  assert.deepEqual(result,{wrote:true,error:''})
  assert.equal(judges,3)
  assert.equal(captures,5)
  assert.equal(hooks.source(),'v5')
})

test('after redundant reads the studio can fix the fully authorized source without another lookup cycle', async t => {
  const {hooks} = harness()
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    const {tools} = JSON.parse(String(init.body))
    switch (++calls) {
      case 1: return reply('',plan())
      case 2: return reply('',call('write',{code:'bad'}))
      case 3: return reply('',call('read',{}))
      case 4: return reply('',call('read',{find:'ba'}))
      case 5: return reply('',call('read',{find:'ad'}))
      case 6:
        assert.deepEqual(tools.map((t: {function:{name:string}}) => t.function.name),['edit'])
        return reply('',call('edit',{changes:[{old:'bad',replacement:'fixed'}]}))
      case 7: return reply('PASS 时间正确')
      default: return reply('已修复')
    }
  })
  const result = await runAgent(connection,model,[],brief,hooks,new AbortController().signal)
  assert.deepEqual(result,{wrote:true,error:''})
  assert.equal(hooks.source(),'fixed')
})

const pitch = () => call('plan',{concept:'LEAD', structure:'base', beats:'beats', alternatives:'SECOND or THIRD'})

test('isolated direction picks another treatment and the reviewer compares matched footage without stale author images', async t => {
  const { hooks, steps } = harness()
  let calls = 0, usage = 0
  const options: FilmstripOptions[] = []
  const requests: {tools?:ReturnType<typeof modelTools>,messages:Message[]}[] = []
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    requests.push(JSON.parse(String(init.body)))
    switch (++calls) {
      case 1: return reply('开始',call('plan',{
        concept:'LEAD',structure:{shape:'ribs'},beats:['rise','turn'],alternatives:['SECOND','THIRD'],
      }))
      case 2: return reply('CHOSEN')
      case 3: return reply('',call('write',{code:'draftA'}))
      case 4: return reply('FIX old-observation')
      case 5: return reply('',call('read',{}))
      case 6: return reply('',call('inspect',{time:2}),call('edit',{changes:[{old:'draftA',replacement:'draftB'}]}))
      case 7: return reply('PASS confirmed')
      default: return reply('完成')
    }
  })
  const result = await runAgent(connection, {...model,vision:true,filmstripFrames:2}, [], {...brief,images:['reference.png']}, {
    ...hooks, usage() { usage++ },
    async filmstrip(input) {
      options.push(input)
      return input.inspect ? {images:['angles.jpg'], times:[2]} :
        {images:[hooks.source()+'.jpg'], times:[1,3], view:'fixed'}
    },
  }, controller.signal)
  assert.deepEqual(result,{wrote:true,error:''})
  assert.equal(usage,8)
  assert.equal(hooks.source(),'draftB')
  assert.equal(requests[1].tools,undefined)
  assert.match(JSON.stringify(requests[1].messages),/ribs.*turn.*SECOND.*THIRD.*reference.png/)
  assert.doesNotMatch(JSON.stringify(requests[0].messages),/pdraw particle compose study/)
  assert.match(JSON.stringify(requests[2].messages),/CHOSEN/)
  assert.match(JSON.stringify(requests[2].messages),/pdraw particle compose study/)
  assert.ok(requests[4].tools?.some(t => t.function.name === 'inspect'))
  assert.deepEqual(options[1],{frames:1,start:2,inspect:true})
  assert.deepEqual(options[2].sampleTimes,[1,3])
  assert.match(JSON.stringify(requests[6].messages),/old-observation.*取景与采样时刻一致.*reference.png.*draftA.jpg.*draftB.jpg/)
  assert.doesNotMatch(JSON.stringify(requests[7].messages),/angles.jpg|draftA.jpg|SECOND/)
  assert.ok(steps.includes('多角度检查造型'))
  assert.ok(steps.includes('对比实拍并检查改动'))
})

test('numeric review keeps the previous finding through a failed selection, with no visual claim', async t => {
  const {hooks} = harness()
  let calls = 0
  const requests:string[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
    requests.push(String(init.body))
    switch (++calls) {
      case 1: return reply('',pitch())
      case 2: return reply('')
      case 3: return reply('',call('write',{code:'draftA'}))
      case 4: return reply('FIX CHECK_THE_CUT')
      case 5: return reply('',call('read',{}))
      case 6: return reply('',call('edit',{changes:[{old:'draftA',replacement:'draftB'}]}))
      case 7: return reply('PASS')
      default: return reply('完成')
    }
  })
  assert.deepEqual(await runAgent(connection,model,[],brief,hooks,new AbortController().signal),{wrote:true,error:''})
  assert.match(requests[2],/LEAD/)
  assert.match(requests[6],/没有附旧图.*CHECK_THE_CUT/)
  assert.doesNotMatch(requests.join(''),/"name":"inspect"|"image_url"/)
})

test('interruptions and manual edits invalidate selection before the first write', async t => {
  for (const abort of [false,true]) {
    const {hooks} = harness()
    const controller = new AbortController()
    let calls = 0
    const fetch = t.mock.method(globalThis,'fetch', async (url: URL) => {
      if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
      if (++calls === 1) return reply('',pitch())
      if (abort) controller.abort()
      else await hooks.apply('manual')
      return reply('CHOSEN')
    })
    await assert.rejects(runAgent(connection,model,[],brief,hooks,controller.signal))
    assert.equal(calls,2)
    assert.equal(hooks.source(),abort?'':'manual')
    fetch.mock.restore()
  }
})

test('first review automatically inspects the peak, survives capture failure, and preserves the timeline warning', async t => {
  for (const fail of [false,true]) {
    const {hooks} = harness()
    const requests:string[] = []
    const captures:FilmstripOptions[] = []
    const fetch = t.mock.method(globalThis,'fetch',async (url:URL,init:RequestInit) => {
      if (url.protocol === 'file:') return new Response(new Uint8Array(skill))
      requests.push(String(init.body))
      switch(requests.length) {
        case 1: return reply('',plan())
        case 2: return reply('',call('write',{code:'let s = time.s; let u = ease_in_out(2,3,s);'}))
        case 3: return reply('PASS')
        default: return reply('完成')
      }
    })
    const result = await runAgent(connection,{...model,vision:true},[],brief,{
      ...hooks,
      async apply(code) { return {...await hooks.apply(code),moments:[2.2,3]} },
      async filmstrip(options) {
        captures.push(options)
        if (options.inspect && fail) throw new Error('no surface')
        return options.inspect ? {times:[2.2],images:['four-angle.jpg']} : {times:[1,2,3],images:['timeline.jpg']}
      },
    },new AbortController().signal)
    assert.deepEqual(result,{wrote:true,error:''})
    assert.deepEqual(captures[1],{frames:1,start:2.2,inspect:true})
    assert.match(requests[2],/smoothstep.*timeline.jpg/)
    if (fail) assert.doesNotMatch(requests[2],/four-angle.jpg|2.20 秒时单独取景/)
    else assert.match(requests[2],/2.20 秒时单独取景.*timeline.jpg.*four-angle.jpg/)
    assert.doesNotMatch(requests[3],/four-angle.jpg/)
    fetch.mock.restore()
  }
})
