import { complete, estimatedInput, type Message, type Model, type Connection, type Tool, type Call, type Usage } from './api.ts'
import { loadSkill, lookupSkill } from './skill.ts'
import { message, type Entry } from './types.ts'

export const system = '你是 ParticleAgent，编辑当前 ParticleDrawing .mcfunction。改动前用一句话回应，随后用工具直接实现，按 ParticleViewer 诊断修正，最后简述结果。问答直接答。小改用 edit，全写用 write，语法不确定查 skill。不要复述代码。'
const text = { type: 'string' }
function tool(name: string, description: string, properties: object, required = Object.keys(properties)): Tool {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }
}
export function modelTools(vision: boolean) {
  const start = { type: 'integer', minimum: 1 }
  const tools = [
    tool('read', '读当前代码，按行分页', { start }, []),
    tool('edit', '替换唯一片段并预览', { old: text, replacement: text }),
    tool('write', '覆盖并预览。如 pdraw particle compose fx at ~ ~2 ~ { draw circle plane xz radius (2) render points samples 160 { look { color = rgb(0.2,0.7,1); style soft_dot; size 0.12; glow additive; } } life 100; }', { code: text }),
    tool('skill', '检索 Design-Particle-VFX v5.1，传关键词或文件路径', { query: text, start }, ['query']),
  ]
  if (vision) tools.push(tool('snapshot', '查看当前预览帧', {}))
  return tools
}

interface Hooks {
  source(): string
  preview(code: string): void
  apply(code: string, reset: boolean): Promise<{ error?: string; duration: number; count: number }>
  capture(): Promise<string>
  stream(text: string, action: string, code: string): void
  entry(entry: Omit<Entry, 'id'>): void
  usage(value: Usage, partial?: boolean): void
}

export function replaceOnce(source: string, search: string, value: string) {
  if (!search || !source.includes(search)) throw new Error('未找到片段，请 read 核对')
  if (source.indexOf(search) !== source.lastIndexOf(search)) throw new Error('匹配多处，请扩大原片段')
  return source.replace(search, () => value)
}

export function page(source: string, start: number) {
  const lines = source.split('\n')
  let result = ''
  for (let i = start - 1; i < lines.length; i++) {
    if (result && result.length + lines[i].length > 3600) return result + '…下一行 ' + (i + 1)
    result += lines[i] + '\n'
  }
  return result || '空'
}

// Complete the in-flight JSON string only for display. Never commit a partial tool call.
export function partialCode(json: string) {
  const match = /"code"\s*:\s*"/.exec(json)
  if (!match) return ''
  const body = json.slice(match.index + match[0].length)
  try { return JSON.parse('"' + body.replace(/"\s*\}?\s*$/, '') + '"') as string } catch { return '' }
}

const names: Record<string, string> = {
  read: '读取当前代码', write: '编写粒子代码', edit: '修改代码片段', skill: '查阅特效技能', snapshot: '查看预览帧',
}

function callArg(arg: unknown, allowEmpty = false) {
  if (typeof arg !== 'string' || (!allowEmpty && !arg.trim())) throw new Error('请提供有效的字符串参数')
  return arg
}

export function initialMessages(history: Entry[], user: Entry, source: string, model: Model, tools: Tool[]) {
  const context: Message[] = [{ role: 'system', content: system }]
  const inputs = user.images?.length
  if (inputs && !model.vision) throw new Error('请启用图片输入，或移除图片')
  const current: Message = { role: 'user', content: inputs
    ? [{ type: 'text', text: user.text }, ...user.images!.map(url => ({ type: 'image_url' as const, image_url: { url } }))]
    : user.text }
  const remaining = model.context - model.output
  const recent: Message[] = []
  const previous = history.filter(e => e.role === 'user' || e.role === 'assistant').slice(-6)
  for (const item of previous.reverse()) {
    const entry: Message = { role: item.role === 'user' ? 'user' : 'assistant', content: item.text.slice(0, 480) }
    if (estimatedInput([...context, entry, ...recent, current], tools) > remaining * 0.8) break
    recent.unshift(entry)
  }
  while (recent[0]?.role === 'assistant') recent.shift()
  if (source.trim()) {
    const include = source.length < 3200 && /改|调整|替换|当前|这个|它|换成|再加|再把|延长|缩短|变成|现有|modify|change|replace|update|current/i.test(user.text)
    const content = include ? '当前代码\n' + source : '已有 ' + source.split('\n').length + ' 行代码，修改前可 read。'
    if (estimatedInput([...context, { role: 'system', content }, ...recent, current], tools) < remaining)
      current.content = typeof current.content === 'string'
        ? content + '\n\n请求：' + current.content
        : [{ type: 'text', text: content }, ...(current.content ?? [])]
  }
  return [...context, ...recent, current]
}

export async function runAgent(connection: Connection, model: Model, history: Entry[], user: Entry, hooks: Hooks, signal: AbortSignal) {
  const tools = modelTools(model.vision)
  const base = initialMessages(history, user, hooks.source(), model, tools)
  const rounds: Message[][] = []
  let hasAnswer = false
  let error = ''
  let wrote = false
  let canWrite = hooks.source()
  let transient = false
  let lastPreview = 0
  const queries = new Set<string>()
  let previousCalls = ''
  let repeated = 0
  let budgetScale = 1.3
  const reply = (text: string) => {
    if (!text.trim()) return
    hooks.entry({ role: 'assistant', text: text.trim(), model: model.id })
    hasAnswer = true
  }

  async function invoke(call: Call, round: Message[]) {
    const name = call.function.name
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
        if (queries.has(key)) result = '已返回该资料，请使用已有结果。'
        else {
          result = lookupSkill(await loadSkill(), detail, line > 1 ? line : undefined)
          queries.add(key)
        }
      } else if (name === 'read') {
        canWrite = hooks.source()
        result = page(canWrite, line)
        detail = '从第 ' + line + ' 行开始'
      } else if (name === 'snapshot' && model.vision) {
        image = await hooks.capture()
        result = '见附图'
      } else if (name === 'write' || name === 'edit') {
        if (hooks.source() !== canWrite) throw new Error('用户已手动编辑，请重新 read')
        const code = name === 'edit'
          ? replaceOnce(canWrite, callArg(args.old), callArg(args.replacement, true))
          : callArg(args.code)
        if (code.length > 1_048_576) throw new Error('代码超过 1 MiB')
        canWrite = code
        wrote = true
        transient = false
        const check = await hooks.apply(code, name === 'write')
        error = check.error ?? ''
        failed = !!error
        detail = error || '预览通过 · ' + code.split('\n').length + ' 行'
        result = error ? '已写入，预览失败，请修正：' + error : '预览通过，时长 ' + check.duration + ' ticks'
      } else throw new Error('工具不可用')
    } catch (e) {
      failed = true
      result = detail = message(e).slice(0, 450)
      if (name === 'write' || name === 'edit') error = result
    }
    signal.throwIfAborted()
    hooks.entry({ role: failed ? 'error' : 'action', text: action, detail })
    round.push({ role: 'tool', tool_call_id: call.id, content: result })
    return image
  }

  try {
    for (let step = 0; step < 12; step++) {
      signal.throwIfAborted()
      let messages = [...base, ...rounds.flat()]
      while (rounds.length > 1 && estimatedInput(messages, tools) * budgetScale + model.output > model.context) {
        rounds.shift()
        messages = [...base, ...rounds.flat()]
      }
      const estimate = estimatedInput(messages, tools)
      const available = model.context - Math.ceil(estimate * budgetScale)
      if (available < 128) throw new Error('剩余上下文不足，请增加上下文长度或精简输入')
      hooks.stream('', '', '')
      const completion = await complete(connection, { ...model, output: Math.min(available, model.output) }, messages, tools, signal, delta => {
        if (signal.aborted) return
        const current = delta.calls.at(-1)?.function
        if (current && !hasAnswer && !delta.text.trim() && names[current.name]) {
          reply('我会先' + names[current.name] + '，再根据预览确认结果。')
        }
        const code = current?.name === 'write' ? partialCode(current.arguments) : ''
        hooks.stream(delta.text, current ? names[current.name] : '', code)
        if (code && hooks.source() === canWrite && Date.now() - lastPreview > 420) {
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
      reply(text)
      if (finish === 'length') throw new Error('达到输出上限，可提高模型输出长度后继续')
      if (!calls.length) {
        if (!text.trim()) throw new Error('模型未返回内容')
        return { wrote, error }
      }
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
      // A valid write is already stored in the editor. Carry only its receipt into the close-out.
      if (wrote && !error && calls.some(c => ['write', 'edit'].includes(c.function.name))) {
        rounds.length = 0
        round[0].tool_calls = calls.map(c => c.function.name === 'write' && c.function.arguments.length > 500
          ? { ...c, function: { name: 'write', arguments: JSON.stringify({ code: '[已写入，可 read 查看]' }) } } : c)
      }
      rounds.push(round)
    }
    throw new Error('已执行 12 轮，当前进度已保留，可继续对话')
  } finally {
    if (!signal.aborted && transient) hooks.preview(hooks.source())
  }
}
