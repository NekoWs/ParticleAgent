import { complete, estimatedInput, type Message, type Model, type Connection, type Tool, type Call, type Usage } from './api.ts'
import { loadSkill, lookupSkill } from './skill.ts'
import { message, type Entry } from './types.ts'
import { patch, readPage, type ReadRange } from './patch.ts'

export const system = '你是 ParticleAgent，编辑 ParticleDrawing .mcfunction。改动前简短回应。已有代码先 read 再 edit 局部修改，空文件用 write。写入自动校验，报错须重新 read 修复，通过后简述结果。语法不确定查 skill。问答直接答。'
const text = { type: 'string' }
function tool(name: string, description: string, properties: object, required = Object.keys(properties)): Tool {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }
}
export function modelTools(vision: boolean, exists = false, read = false) {
  const start = { type: 'integer', minimum: 1 }
  const tools = [
    tool('read', '读取代码与报错，默认从首行开始', { start, column: start }, []),
    tool('skill', '检索 Design-Particle-VFX，传关键词或路径', { query: text, start }, ['query']),
  ]
  if (!exists) tools.push(tool('write', '新建。如 pdraw particle compose fx at ~ ~2 ~ { draw circle plane xz radius (2) render points samples 160 { look { color = rgb(0.2,0.7,1); style soft_dot; size 0.12; glow additive; } } life 100; }', { code: text }))
  else {
    tools.push(tool('validate', '逐 tick 校验当前代码', {}))
    if (read) tools.push(tool('edit', '一次替换多处，old 必须是已读原文的唯一片段，各处不重叠', {
      changes: { type: 'array', items: { type: 'object', properties: { old: text, replacement: text }, required: ['old', 'replacement'] } },
    }))
  }
  if (vision) tools.push(tool('snapshot', '查看当前预览帧', {}))
  return tools
}

type Check = { error?: string; duration: number; checked?: number }
interface Hooks {
  source(): string
  revision(): number
  diagnostic(code: string): string | undefined
  preview(code: string): void
  apply(code: string, reset: boolean): Promise<Check>
  validate(code: string): Promise<Check>
  capture(): Promise<string>
  stream(text: string, action: string, code: string, reasoning?: string): void
  entry(entry: Omit<Entry, 'id'>): void
  usage(value: Usage, partial?: boolean): void
}

// Complete the in-flight JSON string only for display. Never commit a partial tool call.
export function partialCode(json: string) {
  const match = /"code"\s*:\s*"/.exec(json)
  if (!match) return ''
  const body = json.slice(match.index + match[0].length)
  try { return JSON.parse('"' + body.replace(/"\s*\}?\s*$/, '') + '"') as string } catch { return '' }
}

const names: Record<string, string> = {
  read: '读取当前代码', write: '编写粒子代码', edit: '修改代码片段', skill: '查阅特效技能', snapshot: '查看预览帧', validate: '校验粒子代码',
}

function callArg(arg: unknown, allowEmpty = false) {
  if (typeof arg !== 'string' || (!allowEmpty && !arg.trim())) throw new Error('请提供有效的字符串参数')
  return arg
}

export function initialMessages(history: Entry[], user: Entry, source: string, model: Model, tools: Tool[], error?: string) {
  const context: Message[] = [{ role: 'system', content: system }]
  const inputs = user.images?.length
  if (inputs && !model.vision) throw new Error('请启用图片输入，或移除图片')
  const current: Message = { role: 'user', content: inputs
    ? [{ type: 'text', text: user.text }, ...user.images!.map(url => ({ type: 'image_url' as const, image_url: { url } }))]
    : user.text }
  const remaining = model.context - model.output
  const recent: Message[] = []
  const previous = history.filter(e => e.text && (e.role === 'user' || e.role === 'assistant')).slice(-6)
  for (const item of previous.reverse()) {
    const entry: Message = { role: item.role === 'user' ? 'user' : 'assistant', content: item.text.slice(0, 480) }
    if (estimatedInput([...context, entry, ...recent, current], tools) > remaining * 0.8) break
    recent.unshift(entry)
  }
  while (recent[0]?.role === 'assistant') recent.shift()
  if (source.trim()) {
    const content = '当前 ' + source.split('\n').length + ' 行，改动前先 read。' + (error ? '\n编辑器报错：' + error.slice(0, 480) : '')
    if (estimatedInput([...context, { role: 'system', content }, ...recent, current], tools) < remaining)
      current.content = typeof current.content === 'string'
        ? content + '\n\n请求：' + current.content
        : [{ type: 'text', text: content }, ...(current.content ?? [])]
  }
  return [...context, ...recent, current]
}

export async function runAgent(connection: Connection, model: Model, history: Entry[], user: Entry, hooks: Hooks, signal: AbortSignal) {
  const exists = () => !!hooks.source().trim()
  const base = initialMessages(history, user, hooks.source(), model, modelTools(model.vision, exists()), hooks.diagnostic(hooks.source()))
  const rounds: Message[][] = []
  const reads = new Map<Message[], (ReadRange & { revision: number })[]>()
  const queries = new Map<Message[], Set<string>>()
  let permitted: ReadRange[] = []
  let revision = hooks.revision()
  let retries = 0
  let verified: number | undefined
  let written: number | undefined
  let hasAnswer = false
  let error = ''
  let wrote = false
  let attempted = false
  let transient = false
  let lastPreview = 0
  let previousCalls = ''
  let repeated = 0
  let budgetScale = 1.3
  const reply = (text: string, reasoning?: string) => {
    if (!text.trim() && !reasoning) return
    hooks.entry({ role: 'assistant', text: text.trim(), model: model.id, reasoning })
    if (text.trim()) hasAnswer = true
  }

  async function invoke(call: Call, round: Message[]) {
    const name = call.function.name
    if (name === 'write' || name === 'edit') attempted = true
    const action = names[name] ?? '未知工具'
    let result = ''
    let image = ''
    let detail = ''
    let failed = false
    try {
      const args = JSON.parse(call.function.arguments || '{}')
      const line = Number.isSafeInteger(args.start) && args.start > 0 ? args.start : 1
      if (name === 'skill') {
        detail = callArg(args.query)
        const key = detail.trim().toLowerCase() + ':' + line
        if (queries.get(round)?.has(key) || rounds.some(previous => queries.get(previous)?.has(key))) result = '已返回该资料，请使用已有结果。'
        else {
          result = lookupSkill(await loadSkill(), detail, line > 1 ? line : undefined)
          if (!queries.has(round)) queries.set(round, new Set())
          queries.get(round)!.add(key)
        }
      } else if (name === 'read') {
        const code = hooks.source()
        const column = Number.isSafeInteger(args.column) && args.column > 0 ? args.column : 1
        const { from, to, content } = readPage(code, line, column)
        reads.set(round, [...reads.get(round) ?? [], { from, to, revision: hooks.revision() }])
        const issue = hooks.diagnostic(code)
        result = (issue ? '编辑器报错：' + issue.slice(0, 480) + '\n' : '') + (content || '空')
        detail = '从第 ' + line + ' 行开始'
      } else if (name === 'snapshot' && model.vision) {
        image = await hooks.capture()
        result = '见附图'
      } else if (name === 'write' || name === 'edit' || name === 'validate') {
        if (hooks.revision() !== revision) throw new Error('文档已变更，请重新 read')
        const source = hooks.source()
        if (name === 'write' && source.trim()) throw new Error('已有代码只允许先 read 再 edit')
        const code = name === 'validate' ? source : name === 'write'
          ? callArg(args.code) : patch(source, args.changes, permitted)
        if (code.length > 1_048_576) throw new Error('代码超过 1 MiB')
        const writing = name !== 'validate'
        if (writing) {
          wrote = true
          transient = false
          verified = undefined
        }
        hooks.stream('', '正在校验粒子代码…', '')
        const checking = writing ? hooks.apply(code, name === 'write') : hooks.validate(code)
        const version = hooks.revision()
        if (writing) written = version
        const check = await checking
        signal.throwIfAborted()
        if (hooks.revision() !== version || hooks.source() !== code) throw new Error('文档已变更，请重新 read')
        error = check.error || (check.checked === Math.ceil(check.duration) + 1 ? '' : '缺少完整校验结果')
        failed = !!error
        if (!failed && written === version) verified = version
        const summary = name === 'edit' ? args.changes.length + ' 处修改' : code.split('\n').length + ' 行'
        detail = error || '预览通过 · ' + summary + ' · 已检查 ' + check.checked + ' 个时间点'
        result = error ? '校验失败，请 read 当前草稿后 edit 修复：' + error.slice(0, 480)
          : '预览通过，已逐 tick 校验 0–' + check.duration
      } else throw new Error('工具不可用')
    } catch (e) {
      failed = true
      result = detail = message(e).slice(0, 450)
      if (name === 'write' || name === 'edit' || name === 'validate') error = result
    }
    signal.throwIfAborted()
    hooks.entry({ role: failed ? 'error' : 'action', text: action, detail })
    round.push({ role: 'tool', tool_call_id: call.id, content: result })
    return image
  }

  try {
    while (true) {
      signal.throwIfAborted()
      revision = hooks.revision()
      const ranges = () => rounds.flatMap(r => reads.get(r) ?? []).filter(r => r.revision === revision).sort((a, b) => a.from - b.from)
      let tools = modelTools(model.vision, exists(), ranges().length > 0)
      let messages = [...base, ...rounds.flat()]
      while (rounds.length > 1 && estimatedInput(messages, tools) * budgetScale + model.output > model.context) {
        const oldest = rounds.shift()!
        reads.delete(oldest)
        queries.delete(oldest)
        messages = [...base, ...rounds.flat()]
      }
      permitted = ranges()
      tools = modelTools(model.vision, exists(), permitted.length > 0)
      const estimate = estimatedInput(messages, tools)
      const available = model.context - Math.ceil(estimate * budgetScale)
      if (available < 128) throw new Error('剩余上下文不足，请增加上下文长度或精简输入')
      hooks.stream('', '', '', '')
      const completion = await complete(connection, { ...model, output: Math.min(available, model.output) }, messages, tools, signal, delta => {
        if (signal.aborted) return
        const current = delta.calls.at(-1)?.function
        if (current && !hasAnswer && !delta.text.trim() && names[current.name]) {
          reply('我会先' + names[current.name] + '，再根据预览确认结果。')
        }
        const code = current?.name === 'write' && !exists() ? partialCode(current.arguments) : ''
        hooks.stream(error || hooks.revision() !== revision ? '' : delta.text, current ? names[current.name] : '', code, delta.reasoning ?? '')
        if (code && hooks.revision() === revision && Date.now() - lastPreview > 420) {
          lastPreview = Date.now()
          const completeLines = code.slice(0, code.lastIndexOf('\n') + 1).trimEnd().replace(/\\$/, '')
          if (/\brender\b/.test(completeLines)) {
            const depth = completeLines.split('{').length - completeLines.split('}').length
            if (depth >= 0 && depth < 30) {
              transient = true
              hooks.preview(completeLines + '\n' + '}'.repeat(depth))
            }
          }
        }
      }, usage => hooks.usage(usage, true))
      signal.throwIfAborted()
      hooks.usage(completion.usage)
      budgetScale = Math.max(budgetScale, completion.usage.input / estimate * 1.08)
      const { text, calls, finish } = completion
      hooks.stream('', '', '')
      if (finish === 'length') throw new Error('达到输出上限，可提高模型输出长度后继续')
      if (!calls.length) {
        if (wrote) error ||= verified !== hooks.revision() ? '当前版本尚未校验' : hooks.diagnostic(hooks.source()) ?? ''
        if (error && attempted) {
          if (wrote && written !== hooks.revision()) return { wrote, error }
          if (retries++ >= 1) return { wrote, error }
          rounds.push([{ role: 'user', content: '修改未通过，核对当前文档后重试，勿声称完成。' + error.slice(0, 320) }])
          continue
        }
        if (!text.trim()) throw new Error('模型未返回内容')
        reply(text, completion.reasoning)
        return { wrote, error }
      }
      reply(text, completion.reasoning)
      if (!hasAnswer) reply('我会先' + (names[calls[0].function.name] ?? '检查当前效果') + '，再根据预览确认结果。')
      const signature = JSON.stringify(calls.map(c => c.function))
      repeated = signature === previousCalls ? repeated + 1 : 0
      previousCalls = signature
      if (repeated >= 2) throw new Error('模型连续重复同一操作，已停止以节省用量')
      const round: Message[] = [{ role: 'assistant', content: text || null, tool_calls: calls }]
      const images: string[] = []
      for (const call of calls) {
        signal.throwIfAborted()
        hooks.stream('', names[call.function.name], '')
        const image = await invoke(call, round)
        if (image) images.push(image)
      }
      if (images.length) round.push({ role: 'user', content: images.map(url => ({ type: 'image_url', image_url: { url } })) })
      // The editor holds the latest draft. Never resend a long patch or stale reads.
      if (written !== undefined && written !== revision && written === hooks.revision()) {
        for (const previous of rounds) queries.delete(previous)
        rounds.length = 0
        reads.clear()
        round[0].tool_calls = calls.map(c => ['write', 'edit'].includes(c.function.name) && c.function.arguments.length > 500
          ? { ...c, function: { name: c.function.name, arguments: '{}' } } : c)
      }
      rounds.push(round)
    }
  } finally {
    if (!signal.aborted && transient) hooks.preview(hooks.source())
  }
}
