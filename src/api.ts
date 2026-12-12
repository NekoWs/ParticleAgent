import { language, t } from './i18n.ts'

export interface Connection {
  baseUrl: string
  apiKey: string
}

export interface Model {
  id: string
  alias?: string
  vision: boolean
  filmstripFrames?: number
  context: number
  output: number
  effort: string
  effortField: string
}

export interface Call {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } }

export interface Message {
  role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'
  content: string | ContentPart[] | null
  tool_calls?: Call[]
  tool_call_id?: string
}

export interface Tool {
  type: 'function'
  function: {
    name: string
    description?: string
    parameters?: Record<string, unknown>
    strict?: boolean
  }
}

export interface Usage {
  input: number
  output: number
  cached: number
  cacheReported?: boolean
  compressedTurns?: number
  compressedRounds?: number
  reasoning: number
  estimated: boolean
  durationMs: number
  firstTokenMs: number
  tokensPerSecond: number
}

export interface Delta {
  text: string
  calls: Call[]
  reasoning?: string
}

export interface Completion extends Delta {
  usage: Usage
  finish: string
}

type JsonObject = Record<string, unknown>
type TokenField = 'max_tokens' | 'max_completion_tokens'
type RequestMode = { stream: boolean; streamOptions: boolean; tokenField: TokenField }

const requestModes = new Map<string, RequestMode>()

class ProviderError extends Error {
  readonly status: number
  readonly diagnostic: string

  constructor(status: number, diagnostic: string, message: string) {
    super(message)
    this.status = status
    this.diagnostic = diagnostic
  }
}

class IncompleteEventStreamError extends Error {
  constructor() {
    super(t('api.streamEnded'))
  }
}

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : undefined
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function endpoint(connection: Connection, path: 'models' | 'chat/completions'): URL {
  let url: URL
  try {
    url = new URL(connection.baseUrl.trim())
  } catch {
    throw new Error(t('api.invalidUrl'))
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(t('api.credentials'))
  }
  const suppliedPath = url.pathname.replace(/\/+$/, '')
  const prefix = suppliedPath ? suppliedPath.replace(/\/(?:chat\/completions|models)$/, '') : '/v1'
  url.pathname = `${prefix}/${path}`
  url.hash = ''
  return url
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException(t('api.cancelled'), 'AbortError')
}

function providerError(status: number, raw: string): ProviderError {
  let payload: JsonObject | undefined
  try {
    payload = object(JSON.parse(raw))
  } catch {
    // Some gateways return a plain-text error body.
  }
  const detail = payload?.error ?? payload?.detail ?? payload?.message
  const message = string(object(detail)?.message) || string(detail) || (!payload && !raw.trimStart().startsWith('<') ? raw : '')
  return new ProviderError(status, raw, message)
}

function publicError(error: unknown, apiKey: string, url: URL, signal?: AbortSignal): never {
  abortIfNeeded(signal)
  if (error instanceof ProviderError) {
    const secrets = new Set([apiKey, apiKey.trim(), ...url.searchParams.values()])
    let message = error.message
    for (const secret of secrets) {
      if (!secret) continue
      const encoded = encodeURIComponent(secret)
      const queryEncoded = new URLSearchParams({ key: secret }).toString().slice(4)
      const variants = [secret, encoded, queryEncoded, JSON.stringify(secret).slice(1, -1)]
      for (const variant of variants) {
        message = message.replaceAll(variant, t('api.hidden'))
        message = message.replaceAll(variant.replace(/%[A-F\d]{2}/gi, (part) => part.toLowerCase()), t('api.hidden'))
      }
    }
    message = message.replace(/\s+/g, ' ').trim().slice(0, 350)
    const status = error.status >= 400 ? t('api.http', {status: error.status}) : ''
    throw new Error(t(message ? 'api.responseError' : 'api.noDetails', { status, message }))
  }
  throw error
}

async function request(
  apiKey: string,
  url: URL,
  signal?: AbortSignal,
  body?: JsonObject,
  onRequest?: () => void,
): Promise<Response> {
  abortIfNeeded(signal)
  const headers = new Headers({ Accept: body?.stream === true ? 'text/event-stream, application/json' : 'application/json' })
  if (apiKey.trim()) {
    try {
      headers.set('Authorization', `Bearer ${apiKey.trim()}`)
    } catch {
      throw new Error(t('api.invalidKey'))
    }
  }
  if (body) headers.set('Content-Type', 'application/json')
  if (url.origin === globalThis.location?.origin && url.pathname.startsWith('/__local/v1/')) {
    headers.set('X-ParticleAgent', '1')
    headers.set('X-ParticleAgent-Language', language())
  }
  let response: Response
  try {
    const data = body && JSON.stringify(body)
    abortIfNeeded(signal)
    onRequest?.()
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      body: data,
      signal,
      redirect: 'error',
    })
  } catch {
    abortIfNeeded(signal)
    throw new Error(t('api.unreachable'))
  }
  if (!response.ok) throw providerError(response.status, await response.text().catch(() => ''))
  return response
}

async function responseText(response: Response, signal?: AbortSignal): Promise<string> {
  try {
    return await response.text()
  } catch {
    abortIfNeeded(signal)
    throw new Error(t('api.connectionLost'))
  }
}

function jsonContent(raw: string): JsonObject {
  let payload: JsonObject | undefined
  try {
    payload = object(JSON.parse(raw))
  } catch {
    // Invalid JSON from a service does not belong in the displayed error.
  }
  if (!payload) throw new Error(t('api.invalidResponse'))
  if (payload.error) throw providerError(200, raw)
  return payload
}

export async function listModels(connection: Connection, signal?: AbortSignal): Promise<string[]> {
  abortIfNeeded(signal)
  const url = endpoint(connection, 'models')
  const apiKey = connection.apiKey
  try {
    const response = await request(apiKey, url, signal)
    const payload = jsonContent(await responseText(response, signal))
    abortIfNeeded(signal)
    const entries = payload.data ?? payload.models
    if (!Array.isArray(entries)) throw new Error(t('api.invalidList'))
    const ids = entries.map((entry: unknown) => {
      const model = object(entry)
      return (string(model?.id) || string(model?.name) || string(entry)).trim()
    })
    return [...new Set(ids.filter(Boolean))]
  } catch (error) {
    return publicError(error, apiKey, url, signal)
  }
}

function setEffort(body: JsonObject, model: Model): void {
  if (!model.effort.trim() || !model.effortField.trim()) return
  const path = model.effortField.split('.').map((part) => part.trim())
  const requestFields = ['model', 'messages', 'stream', 'stream_options', 'tools', 'max_tokens', 'max_completion_tokens']
  if (path.some((part) => !part || ['__proto__', 'constructor', 'prototype'].includes(part)) || requestFields.includes(path[0])) {
    throw new Error(t('api.fieldConflict'))
  }
  let value: unknown = model.effort.trim()
  try {
    value = JSON.parse(model.effort)
  } catch {
    // Standard effort values such as low, medium and high are strings.
  }
  let target = body
  for (const part of path.slice(0, -1)) {
    const child: JsonObject = {}
    target[part] = child
    target = child
  }
  target[path[path.length - 1]] = value
}

export function estimatedTokens(text: string): number {
  let ascii = 0
  let other = 0
  for (const character of text) {
    if (character.charCodeAt(0) <= 127) ascii += 1
    else other += 1
  }
  return Math.ceil(ascii / 4) + other
}

export function estimatedInput(messages: Message[], tools: Tool[]): number {
  let input = 2 + (tools.length ? estimatedTokens(JSON.stringify(tools)) : 0)
  for (const message of messages) {
    input += 4 + estimatedTokens(message.role)
    if (typeof message.content === 'string') input += estimatedTokens(message.content)
    else if (message.content) {
      for (const part of message.content) {
        input += part.type === 'text' ? estimatedTokens(part.text) : part.image_url.detail === 'low' ? 85 : 256
      }
    }
    if (message.tool_calls) input += estimatedTokens(JSON.stringify(message.tool_calls))
    if (message.tool_call_id) input += estimatedTokens(message.tool_call_id)
  }
  return input
}

function textContent(value: unknown): string {
  if (!Array.isArray(value)) return string(value)
  return value.map((part: unknown) => string(object(part)?.text)).join('')
}

let completionCount = 0

class Accumulator {
  private text = ''
  private reasoning = ''
  private calls = new Map<number, Call>()
  private usage: JsonObject = {}
  private finish = ''
  private firstTokenAt: number | undefined
  private seenChoice = false
  private streaming = true
  private readonly callPrefix = `call_${Date.now().toString(36)}_${(++completionCount).toString(36)}`
  private readonly start: number
  private readonly onDelta: (delta: Delta) => void

  constructor(start: number, onDelta: (delta: Delta) => void) {
    this.start = start
    this.onDelta = onDelta
  }

  get hasOutput(): boolean {
    return this.firstTokenAt !== undefined
  }

  get hasFinishReason(): boolean {
    return Boolean(this.finish)
  }

  private snapshot(): Delta {
    const calls = [...this.calls.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, call]) => ({ ...call, function: { ...call.function } }))
    return this.reasoning ? { text: this.text, calls, reasoning: this.reasoning } : { text: this.text, calls }
  }

  private appendCalls(rawCalls: unknown): boolean {
    if (!Array.isArray(rawCalls)) return false
    let changed = false
    for (const [position, value] of rawCalls.entries()) {
      const raw = object(value)
      if (!raw) continue
      const id = string(raw.id)
      const knownIndex = id ? [...this.calls].find(([, call]) => call.id === id)?.[0] : undefined
      const index = count(raw.index) ?? knownIndex ?? position
      const fn = object(raw.function)
      const call = this.calls.get(index) ?? { id: `${this.callPrefix}_${index}`, type: 'function', function: { name: '', arguments: '' } }
      if (id) call.id = id
      call.function.name += string(fn?.name)
      call.function.arguments += string(fn?.arguments)
      this.calls.set(index, call)
      changed = true
    }
    return changed
  }

  ingest(payload: JsonObject, streaming = true): void {
    this.streaming = streaming
    const usage = object(payload.usage)
    if (usage) this.usage = { ...this.usage, ...usage }
    if (!Array.isArray(payload.choices)) return
    const choice = object(payload.choices.find((value: unknown) => {
      const item = object(value)
      return item && (item.index === 0 || item.index === undefined)
    }))
    if (!choice) return
    this.seenChoice = true
    const output = object(choice.delta ?? choice.message)
    this.finish = string(choice.finish_reason).trim() || this.finish
    if (!output) return
    const text = textContent(output.content)
    const reasoning = textContent(output.reasoning_content) || textContent(output.reasoning)
    this.text += text
    this.reasoning += reasoning
    const callsChanged = this.appendCalls(output.tool_calls)
    if (text || reasoning || callsChanged) this.firstTokenAt ??= performance.now()
    if (text || reasoning || callsChanged) this.onDelta(this.snapshot())
  }

  getUsage(messages: Message[], tools: Tool[]): Usage {
    const input = count(this.usage.prompt_tokens ?? this.usage.input_tokens)
    const output = count(this.usage.completion_tokens ?? this.usage.output_tokens)
    const inputDetails = object(this.usage.prompt_tokens_details ?? this.usage.input_tokens_details)
    const outputDetails = object(this.usage.completion_tokens_details ?? this.usage.output_tokens_details)
    const cached = count(inputDetails?.cached_tokens ?? this.usage.prompt_cache_hit_tokens ?? this.usage.cached_tokens)
    const reasoning = count(outputDetails?.reasoning_tokens ?? this.usage.reasoning_tokens)
    const estimatedReasoning = reasoning ?? estimatedTokens(this.reasoning)
    const estimatedOutput = output ?? (estimatedTokens(this.text) + estimatedReasoning + estimatedTokens(
      [...this.calls.values()].map((call) => call.function.name + call.function.arguments).join(''),
    ))
    const durationMs = performance.now() - this.start
    const firstTokenMs = this.firstTokenAt === undefined ? 0 : this.firstTokenAt - this.start
    const outputDuration = durationMs - firstTokenMs
    return {
      input: input ?? estimatedInput(messages, tools),
      output: estimatedOutput,
      cached: cached ?? 0,
      cacheReported: cached !== undefined && input !== undefined && cached <= input,
      reasoning: estimatedReasoning,
      estimated: input === undefined || output === undefined || (reasoning === undefined && Boolean(this.reasoning)),
      durationMs,
      firstTokenMs,
      tokensPerSecond: estimatedOutput * 1000 / Math.max(1, this.streaming && outputDuration >= 10 ? outputDuration : durationMs),
    }
  }

  result(messages: Message[], tools: Tool[]): Completion {
    if (!this.seenChoice) throw new Error(t('api.noResult'))
    const delta = this.snapshot()
    if (delta.calls.some((call) => !call.function.name)) throw new Error(t('api.noFunction'))
    return { ...delta, usage: this.getUsage(messages, tools), finish: this.finish || (delta.calls.length ? 'tool_calls' : 'stop') }
  }
}

async function* chunks(response: Response, signal: AbortSignal): AsyncGenerator<string> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error(t('api.emptyResponse'))
  const decoder = new TextDecoder()
  let ended = false
  try {
    while (!ended) {
      abortIfNeeded(signal)
      let result: ReadableStreamReadResult<Uint8Array>
      try {
        result = await reader.read()
      } catch {
        abortIfNeeded(signal)
        throw new Error(t('api.connectionLost'))
      }
      ended = result.done
      const text = decoder.decode(result.value, { stream: !ended })
      if (text) yield text
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

class EventStream {
  private buffer = ''
  private data: string[] = []
  private event = ''
  private skipLeadingLf = false
  private readonly accumulator: Accumulator
  private readonly signal: AbortSignal
  done = false

  constructor(accumulator: Accumulator, signal: AbortSignal) {
    this.accumulator = accumulator
    this.signal = signal
  }

  private dispatch(): void {
    abortIfNeeded(this.signal)
    const data = this.data.join('\n')
    this.data = []
    const event = this.event
    this.event = ''
    if (!data.trim()) return
    if (data.trim() === '[DONE]') {
      this.done = true
      return
    }
    if (event === 'error') throw providerError(200, data)
    this.accumulator.ingest(jsonContent(data))
  }

  private line(line: string): void {
    if (!line) {
      this.dispatch()
      return
    }
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
    if (field === 'data') this.data.push(value)
    if (field === 'event') this.event = value
  }

  write(chunk: string, final = false): void {
    if (chunk && this.skipLeadingLf) {
      if (chunk.startsWith('\n')) chunk = chunk.slice(1)
      this.skipLeadingLf = false
    }
    this.buffer += chunk
    let start = 0
    const newline = /\r\n|[\r\n]/g
    for (const match of this.buffer.matchAll(newline)) {
      const index = match.index
      this.line(this.buffer.slice(start, index))
      start = index + match[0].length
      if (match[0] === '\r' && start === this.buffer.length) this.skipLeadingLf = true
      if (this.done) return
    }
    this.buffer = this.buffer.slice(start)
    if (final) {
      if (this.buffer) this.line(this.buffer)
      this.dispatch()
    }
  }
}

async function readCompletion(response: Response, accumulator: Accumulator, signal: AbortSignal): Promise<void> {
  const mediaType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (!response.body && mediaType === 'text/event-stream') throw new IncompleteEventStreamError()
  let format: 'sse' | 'json' | undefined
  let buffer = ''
  const events = new EventStream(accumulator, signal)
  for await (const chunk of chunks(response, signal)) {
    if (!format) {
      buffer += chunk
      const first = buffer.trimStart()[0]
      if (!first) continue
      format = first === '{' || first === '[' ? 'json' : 'sse'
      if (format === 'sse') {
        events.write(buffer)
        buffer = ''
      }
    } else if (format === 'sse') events.write(chunk)
    else buffer += chunk
    if (events.done) break
  }
  abortIfNeeded(signal)
  if (format === 'sse' || (!format && mediaType === 'text/event-stream')) {
    if (!events.done) events.write('', true)
    if (!events.done && !accumulator.hasFinishReason) throw new IncompleteEventStreamError()
  } else accumulator.ingest(jsonContent(buffer), false)
}

export async function complete(
  connection: Connection,
  model: Model,
  messages: Message[],
  tools: Tool[],
  signal: AbortSignal,
  onDelta: (delta: Delta) => void,
  onPartialUsage?: (usage: Usage) => void,
): Promise<Completion> {
  const start = performance.now()
  abortIfNeeded(signal)
  const url = endpoint(connection, 'chat/completions')
  const apiKey = connection.apiKey
  const modeKey = JSON.stringify([url.href, model.id])
  const cachedMode = requestModes.get(modeKey)
  let { stream = true, streamOptions = true, tokenField = 'max_tokens' } = cachedMode ?? {}
  let tokenFieldRetried = false
  let requested = false
  while (true) {
    const body: JsonObject = { model: model.id, messages, stream }
    if (streamOptions) body.stream_options = { include_usage: true }
    if (tools.length) body.tools = tools
    if (Number.isSafeInteger(model.output) && model.output > 0) body[tokenField] = model.output
    const accumulator = new Accumulator(start, onDelta)
    try {
      abortIfNeeded(signal)
      setEffort(body, model)
      const response = await request(apiKey, url, signal, body, () => { requested = true })
      await readCompletion(response, accumulator, signal)
      abortIfNeeded(signal)
      const result = accumulator.result(messages, tools)
      requestModes.delete(modeKey)
      if (!stream || !streamOptions || tokenField !== 'max_tokens') {
        requestModes.set(modeKey, { stream, streamOptions, tokenField })
        if (requestModes.size > 64) {
          const oldest = requestModes.keys().next().value
          if (oldest !== undefined) requestModes.delete(oldest)
        }
      }
      return result
    } catch (error) {
      if (requested && (signal.aborted || accumulator.hasOutput || error instanceof IncompleteEventStreamError)) {
        onPartialUsage?.({ ...accumulator.getUsage(messages, tools), estimated: true })
      }
      abortIfNeeded(signal)
      if (error instanceof ProviderError && !accumulator.hasOutput && [200, 400, 404, 415, 422, 501].includes(error.status)) {
        const detail = error.diagnostic.toLowerCase()
        const rejectsField = /unsupported|unknown|unrecogni[sz]ed|unexpected|unavailable|disabled|extra_forbidden|invalid (?:parameter|argument|value)|not (?:supported|allowed|permitted|accepted|available|enabled|implemented)|does not support|only supports|only allowed|不支持|无效|不允许|未知|未实现/.test(detail)
        if (rejectsField && streamOptions && /\b(?:stream_options|include_usage)\b/.test(detail)) {
          streamOptions = false
          continue
        }
        if (rejectsField && stream && /\b(?:stream|streaming)\b/.test(detail)) {
          stream = false
          streamOptions = false
          continue
        }
        if (!tokenFieldRetried && Object.hasOwn(body, tokenField) && rejectsField && new RegExp(`\\b${tokenField}\\b`).test(detail)) {
          tokenField = tokenField === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'
          tokenFieldRetried = true
          continue
        }
      }
      return publicError(error, apiKey, url, signal)
    }
  }
}
