import assert from 'node:assert/strict'
import test from 'node:test'
import { complete, estimatedInput, listModels } from '../src/api.ts'
import type { Connection, Delta, Message, Model, Tool, Usage } from '../src/api.ts'

const connection: Connection = { baseUrl: 'https://models.example', apiKey: 'fake-key-for-testing' }
const model: Model = { id: 'mock', vision: true, context: 16_384, output: 200, effort: '', effortField: '' }
const messages: Message[] = [{ role: 'user', content: '画一颗星' }]
const tools: Tool[] = [{
  type: 'function',
  function: { name: 'draw', parameters: { type: 'object', properties: { x: { type: 'number' } } } },
}]

function choice(delta: unknown, finish_reason: string | null = null) {
  return { choices: [{ index: 0, delta, finish_reason }] }
}

function event(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\r\n\r\n`
}

function byteStream(text: string, size: number): Response {
  const bytes = new TextEncoder().encode(text)
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < bytes.length; index += size) controller.enqueue(bytes.slice(index, index + size))
      controller.close()
    },
  }))
}

test('normalizes API URLs and returns unique model IDs', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.href, 'https://models.example/custom/v1/models?mode=beta')
    assert.equal(init.method, 'GET')
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${connection.apiKey}`)
    return Response.json({ data: [{ id: 'one' }, { id: 'two' }, { id: 'one' }, {}] })
  })
  const ids = await listModels({ ...connection, baseUrl: ' https://models.example/custom/v1/chat/completions/?mode=beta#x ' })
  assert.deepEqual(ids, ['one', 'two'])
  assert.equal(fetch.mock.callCount(), 1)
})

test('sends the local-proxy header only to the current origin', async (t) => {
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('http://localhost:5173/') })
  t.after(() => {
    if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation)
    else Reflect.deleteProperty(globalThis, 'location')
  })
  const fetch = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/__local/v1/models')
    assert.equal(new Headers(init.headers).get('X-ParticleAgent'), url.hostname === 'localhost' ? '1' : null)
    return Response.json({ data: [] })
  })
  await listModels({ baseUrl: 'http://localhost:5173/__local/v1', apiKey: '' })
  await listModels({ baseUrl: 'https://models.example/__local/v1', apiKey: '' })
  assert.equal(fetch.mock.callCount(), 2)
})

test('reads Unicode split across SSE bytes, interleaved calls, and final usage', async (t) => {
  const actualMessages: Message[] = [{
    role: 'user',
    content: [{ type: 'text', text: '附图' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }],
  }]
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/v1/chat/completions')
    assert.deepEqual(JSON.parse(String(init.body)), {
      model: model.id,
      messages: actualMessages,
      stream: true,
      stream_options: { include_usage: true },
      tools,
      max_tokens: 200,
      provider: { reasoning: { budget: 128 } },
    })
    const payload = ': heartbeat\r\n\r\n' +
      'data: {"choices":\r\ndata: [{"index":0,"delta":{"content":"星✨"}}]}\r\n\r\n' +
      event(choice({ tool_calls: [
        { index: 0, id: 'first', function: { name: 'dr', arguments: '{"x":' } },
        { index: 1, id: 'second', function: { name: 'draw', arguments: '{"x":2' } },
      ] })) +
      event(choice({ tool_calls: [
        { index: 1, function: { arguments: '}' } },
        { index: 0, function: { name: 'aw', arguments: '1}' } },
      ] }, 'tool_calls')) +
      event({ choices: [], usage: {
        prompt_tokens: 123,
        completion_tokens: 45,
        prompt_tokens_details: { cached_tokens: 34 },
        completion_tokens_details: { reasoning_tokens: 5 },
      } }) +
      'data: [DONE]\r\n\r\n'
    return byteStream(payload, 1)
  })
  const seen: Delta[] = []
  const output = await complete(connection, { ...model, effortField: 'provider.reasoning.budget', effort: '128' }, actualMessages, tools, new AbortController().signal, (delta) => seen.push(delta))
  assert.equal(output.text, '星✨')
  assert.equal(output.finish, 'tool_calls')
  assert.deepEqual(output.calls, [
    { id: 'first', type: 'function', function: { name: 'draw', arguments: '{"x":1}' } },
    { id: 'second', type: 'function', function: { name: 'draw', arguments: '{"x":2}' } },
  ])
  assert.equal(seen.length, 3)
  assert.equal(seen[1].calls[0].function.arguments, '{"x":')
  assert.equal(seen[1].calls[0].function.name, 'dr')
  assert.equal(output.usage.input, 123)
  assert.equal(output.usage.output, 45)
  assert.equal(output.usage.cached, 34)
  assert.equal(output.usage.reasoning, 5)
  assert.equal(output.usage.estimated, false)
  assert.ok(output.usage.durationMs >= output.usage.firstTokenMs)
  assert.ok(Number.isFinite(output.usage.tokensPerSecond))
})

test('reads JSON assistant messages and estimates missing usage', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/chat/completions')
    assert.equal(JSON.parse(String(init.body)).reasoning_effort, 'high')
    return Response.json({ choices: [{ message: { content: '你好', reasoning_content: '方案' }, finish_reason: 'stop' }] })
  })
  const seen: Delta[] = []
  const result = await complete(
    { ...connection, baseUrl: 'https://models.example/models' },
    { ...model, effortField: 'reasoning_effort', effort: 'high' },
    messages,
    [],
    new AbortController().signal,
    (delta) => seen.push(delta),
  )
  assert.deepEqual(seen, [{ text: '你好', calls: [], reasoning: '方案' }])
  assert.equal(result.reasoning, '方案')
  assert.equal(result.finish, 'stop')
  assert.ok(result.usage.input > 0)
  assert.equal(result.usage.output, 4)
  assert.equal(result.usage.reasoning, 2)
  assert.equal(result.usage.estimated, true)
})

test('streams explicit reasoning fields independently from the answer', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    assert.deepEqual(JSON.parse(String(init.body)).messages, messages)
    return byteStream(
      event(choice({ reasoning_details: [{ text: '其他元数据' }] })) +
      event(choice({ reasoning_content: '先看' })) +
      event(choice({ reasoning_content: '', reasoning: [{ text: '轨迹' }] })) +
      event(choice({ content: '<think>正文标记</think>答案' }, 'stop')) +
      'data: [DONE]\r\n\r\n',
      3,
    )
  })
  const seen: Delta[] = []
  const output = await complete(connection, model, messages, [], new AbortController().signal, (delta) => seen.push(delta))
  assert.deepEqual(seen, [
    { text: '', calls: [], reasoning: '先看' },
    { text: '', calls: [], reasoning: '先看轨迹' },
    { text: '<think>正文标记</think>答案', calls: [], reasoning: '先看轨迹' },
  ])
  assert.equal(output.reasoning, '先看轨迹')
  assert.equal(output.text, '<think>正文标记</think>答案')
})

test('measures JSON throughput over the full request duration', async (t) => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  t.mock.method(globalThis, 'fetch', async () => {
    time = 120
    return Response.json({ choices: [{ message: { content: 'ready' } }], usage: { input_tokens: 12, output_tokens: 30 } })
  })
  const result = await complete(connection, model, messages, [], new AbortController().signal, () => { time = 150 })
  assert.equal(result.usage.firstTokenMs, 120)
  assert.equal(result.usage.durationMs, 150)
  assert.equal(result.usage.tokensPerSecond, 200)
})

test('finishes at the SSE sentinel without waiting for the server to close the body', async (t) => {
  let cancelled = false
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const data = `data: ${JSON.stringify(choice({ content: 'ok' }))}\r\rdata: [DONE]\r\r`
      controller.enqueue(new TextEncoder().encode(data))
    },
    cancel() { cancelled = true },
  })))
  const output = await complete(connection, model, messages, [], new AbortController().signal, () => {})
  assert.equal(output.text, 'ok')
  assert.equal(output.finish, 'stop')
  assert.equal(cancelled, true)
})

test('accepts a finish reason as the final event when the sentinel is omitted', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => byteStream(
    event(choice({ content: 'ok' })) + `data: ${JSON.stringify(choice({}, 'length'))}`,
    13,
  ))
  const output = await complete(connection, model, messages, [], new AbortController().signal, () => {})
  assert.equal(output.text, 'ok')
  assert.equal(output.finish, 'length')
})

test('rejects EOF without a completion marker even if a tool call has valid arguments', async (t) => {
  const pending = { index: 0, id: 'call_write', function: { name: 'write', arguments: '{"content":"hello"}' } }
  const fetch = t.mock.method(globalThis, 'fetch', async () => byteStream(
    event(choice({ tool_calls: [pending] })) + event({ choices: [], usage: { prompt_tokens: 34, completion_tokens: 15 } }),
    17,
  ))
  const seen: Delta[] = []
  const usage: Usage[] = []
  await assert.rejects(complete(connection, model, messages, tools, new AbortController().signal,
    (delta) => seen.push(delta), (partial) => usage.push(partial)), /模型完成前中断/)
  assert.equal(seen[0].calls[0].function.arguments, pending.function.arguments)
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(usage.map((row) => [row.input, row.output, row.estimated]), [[34, 15, true]])
})

test('reports input usage when the SSE body ends before any tokens arrive', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }))
  const usage: Usage[] = []
  await assert.rejects(complete(connection, model, messages, [], new AbortController().signal,
    () => {}, (partial) => usage.push(partial)), /模型完成前中断/)
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(usage.map((row) => [row.input, row.output, row.estimated]), [[estimatedInput(messages, []), 0, true]])
})

test('retries explicitly rejected stream options, stream mode, and token field', async (t) => {
  const fallback = { ...connection, baseUrl: 'https://fallback.models.example' }
  const requests: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const payload = JSON.parse(String(init.body))
    requests.push(payload)
    if (payload.stream_options) return Response.json({ error: { message: 'Unsupported parameter: stream_options' } }, { status: 400 })
    if (payload.stream) return byteStream('event: error\ndata: {"message":"Streaming not supported"}\n\n', 9)
    if (payload.max_tokens) return Response.json({ error: { message: 'Unsupported parameter: max_tokens. Use max_completion_tokens.' } }, { status: 422 })
    assert.equal(new Headers(init.headers).get('Accept'), 'application/json')
    return Response.json({ choices: [{ message: { content: 'ready' } }], usage: { input_tokens: 12, output_tokens: 1 } })
  })
  const result = await complete(fallback, model, messages, [], new AbortController().signal, () => {})
  assert.equal(result.text, 'ready')
  assert.equal(result.usage.estimated, false)
  assert.equal(requests.length, 4)
  assert.deepEqual(requests.map((request) => request.stream), [true, true, false, false])
  assert.equal(requests[3].max_completion_tokens, model.output)
  assert.equal(requests[3].max_tokens, undefined)
  await complete(fallback, model, messages, [], new AbortController().signal, () => {})
  assert.equal(requests.length, 5)
  assert.deepEqual(requests[4], requests[3])
})

test('redacts credentials from provider errors and never retries authorization failures', async (t) => {
  const queryKey = 'query key?with/special+chars'
  const encodedQueryKey = new URLSearchParams({ key: queryKey }).toString().slice(4).replace(/%[A-F\d]{2}/g, (part) => part.toLowerCase())
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message:
    `Unauthorized ${connection.apiKey}, ${encodeURIComponent(queryKey)}, and ${encodedQueryKey}`,
  } }, { status: 401 }))
  await assert.rejects(
    complete({ ...connection, baseUrl: `${connection.baseUrl}?key=${encodeURIComponent(queryKey)}` }, model, messages, tools, new AbortController().signal, () => {}),
    (error: Error) => {
      assert.match(error.message, /401.*Unauthorized/)
      assert.ok(!error.message.includes(connection.apiKey))
      assert.ok(!error.message.includes(queryKey))
      assert.ok(!error.message.includes(encodeURIComponent(queryKey)))
      assert.ok(!error.message.includes(encodedQueryKey))
      return true
    },
  )
  assert.equal(fetch.mock.callCount(), 1)
})

test('preserves cancellation before fetch and while reading the response body', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(event(choice({ content: '开始' }))))
      init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason), { once: true })
    },
  })))
  const before = new AbortController()
  before.abort('private reason')
  await assert.rejects(listModels(connection, before.signal), { name: 'AbortError' })
  const usage: Usage[] = []
  await assert.rejects(complete(connection, model, messages, [], before.signal, () => {}, (partial) => usage.push(partial)), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(usage.length, 0)
  const during = new AbortController()
  await assert.rejects(
    complete(connection, model, messages, [], during.signal, () => during.abort('private reason'), (partial) => usage.push(partial)),
    { name: 'AbortError', message: '请求已取消。' },
  )
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(usage.map((row) => [row.input, row.output, row.estimated]), [[estimatedInput(messages, []), 2, true]])
})

test('keeps API keys out of request URLs, bodies, and transport errors', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('Authorization'), `Bearer ${connection.apiKey}`)
    assert.ok(!url.href.includes(connection.apiKey))
    assert.ok(!String(init.body).includes(connection.apiKey))
    if (init.method === 'POST') throw new Error(`Network error includes ${connection.apiKey}`)
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new Error(`Body stream error includes ${connection.apiKey}`)) },
    }))
  })
  await assert.rejects(complete(connection, model, messages, [], new AbortController().signal, () => {}), {
    message: '无法连接到模型服务。请检查 API 地址、网络和跨域设置。',
  })
  await assert.rejects(listModels(connection), { message: '读取模型服务响应时连接中断。' })
  assert.equal(fetch.mock.callCount(), 2)
  await assert.rejects(listModels({ ...connection, apiKey: `${connection.apiKey}\ninvalid` }), { message: 'API Key 包含无效的字符。' })
  await assert.rejects(listModels({ ...connection, baseUrl: `https://user:${connection.apiKey}@models.example` }), /API 地址/)
  assert.equal(fetch.mock.callCount(), 2)
})

test('reports estimated partial usage without replaying a failed stream', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => byteStream(
    event(choice({ content: '开始' })) + 'event: error\ndata: Streaming not supported\n\n',
    32,
  ))
  const usage: Usage[] = []
  await assert.rejects(
    complete(connection, model, messages, [], new AbortController().signal, () => {}, (partial) => usage.push(partial)),
    /Streaming not supported/,
  )
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual(usage.map((row) => [row.output, row.estimated]), [[2, true]])
})

test('rejects an unsafe reasoning path before it can reach fetch', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const signal = new AbortController().signal
  await assert.rejects(complete(connection, { ...model, effort: 'true', effortField: 'a.__proto__.b' }, messages, [], signal, () => {}), /推理字段/)
  await assert.rejects(complete(connection, { ...model, effort: 'true', effortField: 'stream_options.include_usage' }, messages, [], signal, () => {}), /推理字段/)
  assert.equal(fetch.mock.callCount(), 0)
})
