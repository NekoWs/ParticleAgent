import { complete, estimatedInput, estimatedTokens, type Message, type Model, type Connection, type Tool, type Call, type Usage } from './api.ts'
import { loadSkill, lookupToolHint } from './skill.ts'
import { message, type Entry } from './types.ts'
import { explainIssue, unwrapDocument } from './diagnostics.ts'
import { patch, readPage, type ReadRange } from './patch.ts'
import { defaultFilmstripFrames, maxFilmstripFrames, type Filmstrip, type FilmstripOptions } from './viewer-protocol.ts'
import { CycleGuard, mergeEdits } from './tool-plan.ts'
import { designBrief, syntaxBrief } from './design.ts'

export const system = '你是 ParticleAgent，编辑 ParticleDrawing .mcfunction。改动前简短回应。已有代码先 read 再 edit，空文件用 write。写入自动校验，报错重新 read 修复，完成后简述结果。只查缺失语法，资料足够就动手。问答直接答。'
const text = { type: 'string' }
function tool(name: string, description: string, properties: object, required = Object.keys(properties)): Tool {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }
}
export function modelTools(vision: boolean, exists = false, read = false, long = false, frames = defaultFilmstripFrames) {
  const start = { type: 'integer', minimum: 1 }
  const tools: Tool[] = []
  if (!exists) {
    tools.push(tool('write', '写完整 pdraw 命令，按需选择 compose、emitter 等。', { code: text }))
  } else {
    tools.push(long
      ? tool('read', '长文件用 find 定位原文或标识符，也可从 start 行 column 列分页', { find: text, start, column: start }, [])
      : tool('read', '读取当前代码与报错，默认从首行开始', { start, column: start }, []))
    tools.push(tool('validate', '检查现有代码。写入已自动校验', {}))
  }
  tools.push(tool('skill', '按需查具体语法、函数或文件路径，避免同义重复查询', { query: text, start }, ['query']))
  if (vision) {
    const seconds = { type:'number', minimum:0 }
    tools.push(tool('snapshot', '查看当前帧。连续演出用 timeline=true 看全片胶片条（默认 ' + frames + ' 帧）。可传 frames 指定帧数，start/end 按秒复查局部。', {
      timeline:{type:'boolean'}, frames:{...start, maximum:maxFilmstripFrames}, start:seconds, end:seconds,
    }, []))
  }
  // Append newly authorized actions. Reordering or deleting earlier tool
  // definitions destroys the reusable prefix for many prompt templates.
  if (exists && read) tools.push(tool('edit', '一次提交所有不重叠的修改。old 为已读的唯一原文。可选 through 仅用于大段改写，此时 old 和 through 分别是唯一首尾原文，替换含两端。', {
    changes: { type: 'array', items: { type: 'object', properties: { old: text, through: text, replacement: text }, required: ['old', 'replacement'] } },
  }))
  return tools
}

type Check = { error?: string; duration: number; checked?: number; count?: number; warning?: string; review?: string }
interface Hooks {
  source(): string
  revision(): number
  diagnostic(code: string): string | undefined
  preview(code: string): void
  apply(code: string, reset: boolean): Promise<Check>
  validate(code: string): Promise<Check>
  capture(timeline?: boolean): Promise<string>
  filmstrip(options: FilmstripOptions): Promise<Filmstrip>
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
    const content = '当前 ' + source.split('\n').length + ' 行。' + (source.length > 3600 ? '可用 read(find) 定位。' : '') + (error ? '\n编辑器报错：' + error.slice(0, 480) : '')
    if (estimatedInput([...context, { role: 'system', content }, ...recent, current], tools) < remaining)
      current.content = typeof current.content === 'string'
        ? content + '\n\n请求：' + current.content
        : [{ type: 'text', text: content }, ...(current.content ?? [])]
  }
  return [...context, ...recent, current]
}

export async function runAgent(connection: Connection, model: Model, history: Entry[], user: Entry, hooks: Hooks, signal: AbortSignal) {
  const exists = () => !!hooks.source().trim()
  const brief = designBrief(user.text, exists())
  const frameCount = model.filmstripFrames ?? defaultFilmstripFrames
  const availableTools = (read: boolean) => modelTools(model.vision, exists(), read, hooks.source().length > 3600, frameCount)
  const rounds: Message[][] = []
  const reads = new Map<Message[], (ReadRange & { revision: number })[]>()
  const queries = new Map<Message[], Set<string>>()
  let permitted: ReadRange[] = []
  let revision = hooks.revision()
  let prefix: { revision: number; messages: Message[] } | undefined
  let retries = 0
  let verified: number | undefined
  let receipt: { version: number; check: Check } | undefined
  let rejected = ''
  let misses = 0
  const failedDrafts: string[] = []
  let clipped = false
  let readBudget = 3600
  let written: number | undefined
  let hasAnswer = false
  let error = ''
  let wrote = false
  let attempted = false
  let transient = false
  let lastPreview = 0
  const cycles = new CycleGuard()
  let budgetScale = 1.3
  const reply = (text: string, reasoning?: string) => {
    if (!text.trim() && !reasoning) return
    hooks.entry({ role: 'assistant', text: text.trim(), model: model.id, reasoning })
    if (text.trim()) hasAnswer = true
  }

  async function invoke(call: Call, round: Message[], calls: Call[]) {
    const name = call.function.name
    if (name === 'write' || name === 'edit') attempted = true
    let action = names[name] ?? '未知工具'
    let result = ''
    let pictures: string[] | undefined
    let detail = ''
    let failed = false
    let warning = false
    try {
      const args = (name === 'edit' || name === 'write' ? mergeEdits(calls) : undefined) ?? JSON.parse(call.function.arguments || '{}')
      const line = Number.isSafeInteger(args.start) && args.start > 0 ? args.start : 1
      if (name === 'skill') {
        detail = callArg(args.query)
        const key = detail.trim().toLowerCase() + ':' + line
        if (queries.get(round)?.has(key) || rounds.some(previous => queries.get(previous)?.has(key))) result = '已返回该资料，请使用已有结果。'
        else {
          result = lookupToolHint(await loadSkill(), detail, line > 1 ? line : undefined)
          if ([...rounds, round].some(r => r.some(m => m.role === 'tool' && m.content === result)))
            result = '与上面的资料相同，无需重复查阅。'
          if (!queries.has(round)) queries.set(round, new Set())
          queries.get(round)!.add(key)
        }
      } else if (name === 'read') {
        const code = hooks.source()
        const column = Number.isSafeInteger(args.column) && args.column > 0 ? args.column : 1
        const find = args.find ? callArg(args.find) : undefined
        let page = readPage(code, line, column, 3600, find)
        if (estimatedTokens(page.content) > readBudget) page = readPage(code, line, column, readBudget, find)
        const { from, to, content } = page
        const duplicate = hooks.revision() === revision && permitted.some(range => range.from <= from && range.to >= to)
        if (!duplicate) reads.set(round, [...reads.get(round) ?? [], { from, to, revision: hooks.revision() }])
        const issue = hooks.diagnostic(code)
        result = (issue ? '编辑器报错：' + explainIssue(code, issue).slice(0, 480) + '\n' : '') +
          (duplicate ? '该范围已读，原文未变，可直接 edit。' : content || '空')
        detail = find ? '定位 ' + find.slice(0, 64) : '从第 ' + line + ' 行开始'
      } else if (name === 'snapshot' && model.vision) {
        if (args.timeline === true || args.frames !== undefined || args.start !== undefined || args.end !== undefined) {
          action = '查看胶片条'
          const { frames = frameCount, start, end } = args
          if (!Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames)
            throw new Error('frames 应为 1–' + maxFilmstripFrames + ' 的整数')
          if ([start,end].some(n => n !== undefined && (!Number.isFinite(n) || n < 0)) || (end !== undefined && end <= (start ?? 0)))
            throw new Error('起止时间应为秒数，结束时间须晚于开始时间')
          hooks.stream('', '正在渲染 ' + frames + ' 帧胶片条…', '')
          const strip = await hooks.filmstrip({ frames, start, end })
          pictures = strip.images
          detail = frames + ' 帧 · ' + pictures.length + ' 张图 · ' + strip.times[0].toFixed(2) + '–' + strip.times.at(-1)!.toFixed(2) + ' 秒'
          result = detail + '，按页从左至右、从上至下，标注帧号和秒数。'
        } else {
          pictures = [await hooks.capture()]
          detail = result = '当前预览帧'
        }
      } else if (name === 'write' || name === 'edit' || name === 'validate') {
        const writing = name !== 'validate'
        if (hooks.revision() !== revision && (writing || written !== hooks.revision())) throw new Error('文档已变更，请重新 read')
        const source = hooks.source()
        if (name === 'write' && source.trim()) throw new Error('已有代码只允许先 read 再 edit')
        const code = name === 'validate' ? source : name === 'write'
          ? unwrapDocument(callArg(args.code)) : patch(source, args.changes, permitted)
        if (code.length > 1_048_576) throw new Error('代码超过 1 MiB')
        if (writing) {
          if (failedDrafts.includes(code)) throw new Error('该草稿已校验失败，请换一种修复方式')
          wrote = true
          transient = false
          verified = undefined
          rejected = ''
          receipt = undefined
        }
        hooks.stream('', '正在校验粒子代码…', '')
        const cached = !writing && receipt?.version === hooks.revision() && !hooks.diagnostic(code) ? receipt.check : undefined
        const checking = cached ?? (writing ? hooks.apply(code, name === 'write') : hooks.validate(code))
        const version = hooks.revision()
        if (writing) written = version
        const check = await checking
        signal.throwIfAborted()
        if (hooks.revision() !== version || hooks.source() !== code) throw new Error('文档已变更，请重新 read')
        error = rejected || check.error || (check.checked === Math.ceil(check.duration) + 1 ? '' : '缺少完整校验结果')
        failed = !!error
        if (writing) {
          misses = 0
          if (check.error && (check.checked !== undefined || /第\s*\d+\s*行/.test(check.error)) && !check.error.includes('超时')) {
            failedDrafts.push(code)
            if (failedDrafts.length > 4) failedDrafts.shift()
          }
          if (!failed) failedDrafts.length = 0
        }
        if (!failed) receipt = { version, check }
        if (!failed && written === version) verified = version
        const summary = name === 'edit' ? args.changes.length + ' 处修改' : code.split('\n').length + ' 行'
        const peak = check.count === undefined ? '' : ' · 峰值 ' + check.count + ' 粒子'
        warning = !!check.warning
        detail = error || (check.warning ? '注意 · ' + check.warning : '预览通过 · ' + summary + ' · 已检查 ' + check.checked + ' 个时间点' + peak)
        const next = brief ? '检查主体辨识度、构图和节奏。无需修改就直接回复，勿为确认重读。' : '已校验，无需重读，完成后简短回复。'
        result = error ? '未通过，请 read 后 edit 修复：' + explainIssue(code, error).slice(0, 480)
          : (warning ? '预览警告' : '预览通过') + '，已逐 tick 校验 0–' + check.duration + peak +
            (check.review && brief ? '\n' + check.review : '') +
            (check.warning ? '。注意：' + check.warning : writing ? '。' + next : '')
      } else throw new Error('工具不可用')
    } catch (e) {
      failed = true
      result = detail = message(e).slice(0, 450)
      if (name === 'write' || name === 'edit') {
        rejected = result
        misses++
      }
      if (name === 'write' || name === 'edit' || name === 'validate') error = rejected || result
    }
    signal.throwIfAborted()
    hooks.entry({ role: failed ? 'error' : warning ? 'warning' : 'action', text: action, detail, ...(pictures ? { images:pictures } : {}) })
    if (misses >= 4) throw new Error('连续修改均未写入，已停止重复尝试，当前版本已保留')
    round.push({ role: 'tool', tool_call_id: call.id, content: result })
    return pictures
  }

  try {
    while (true) {
      signal.throwIfAborted()
      if (revision !== hooks.revision() && written !== hooks.revision()) {
        rounds.length = 0
        reads.clear()
        queries.clear()
        failedDrafts.length = 0
        misses = 0
      }
      revision = hooks.revision()
      const ranges = () => rounds.flatMap(r => reads.get(r) ?? []).filter(r => r.revision === revision).sort((a, b) => a.from - b.from)
      let tools = availableTools(ranges().length > 0)
      const issue = hooks.diagnostic(hooks.source())
      // Keep history and the task introduction byte-identical between tool
      // calls. Fresh diagnostics are appended in tool results, never spliced in.
      if (prefix?.revision !== revision) {
        const messages = initialMessages(history, user, hooks.source(), model, tools, rounds.length ? undefined : issue)
        if (brief && verified !== revision) {
          const syntax = exists() && !error ? '' : '\n' + syntaxBrief(user.text)
          messages[0] = { role: 'system', content: system + '\n' + brief + syntax }
        }
        prefix = { revision, messages }
      }
      const base = prefix.messages
      let messages = [...base, ...rounds.flat()]
      while (rounds.length > 1 && estimatedInput(messages, tools) * budgetScale + model.output > model.context) {
        const oldest = rounds.shift()!
        reads.delete(oldest)
        queries.delete(oldest)
        messages = [...base, ...rounds.flat()]
      }
      permitted = ranges()
      tools = availableTools(permitted.length > 0)
      const estimate = estimatedInput(messages, tools)
      const available = model.context - Math.ceil(estimate * budgetScale)
      if (available < 128) throw new Error('剩余上下文不足，请增加上下文长度或精简输入')
      hooks.stream('', '', '', '')
      let lastParse = -Infinity
      let partial = ''
      const empty = !exists()
      const completion = await complete(connection, { ...model, output: Math.min(available, model.output) }, messages, tools, signal, delta => {
        if (signal.aborted) return
        const current = delta.calls.at(-1)?.function
        if (current && !hasAnswer && !delta.text.trim() && names[current.name]) {
          reply('我会先' + names[current.name] + '，再根据预览确认结果。')
        }
        if (current?.name === 'write' && empty && performance.now() - lastParse >= 50) {
          lastParse = performance.now()
          partial = partialCode(current.arguments)
        }
        const code = current?.name === 'write' ? partial : ''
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
      if (finish === 'length') {
        if (!clipped && (calls.some(c => ['edit','write'].includes(c.function.name)) || (brief && !wrote && !text.trim())) && available >= model.output) {
          clipped = true
          rounds.push([{ role: 'user', content: '输出超限，未执行。请直接调用工具，精简代码，共用 let 和 repeat。' + (exists() ? '大段替换用 old 与 through 首尾定位。' : '') }])
          continue
        }
        throw new Error('达到输出上限，可提高模型输出长度后继续')
      }
      if (!['stop','tool_calls','function_call'].includes(finish))
        throw new Error('模型异常结束，本轮操作未执行：' + finish.slice(0, 60))
      if (!calls.length) {
        if (finish !== 'stop') throw new Error('模型没有返回完整工具调用，本轮未执行')
        if (!wrote && revision !== hooks.revision()) throw new Error('代码已手动更新，已丢弃过期回复')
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
      cycles.observe(calls, revision)
      const reading = calls.filter(c => c.function.name === 'read').length
      const overhead = estimatedInput(base, availableTools(true)) + 180 + estimatedTokens(issue?.slice(0, 480) ?? '')
      readBudget = Math.max(128, Math.floor((model.context / budgetScale - overhead - 256) / Math.max(1, reading)))
      const round: Message[] = [{ role: 'assistant', content: text || null, tool_calls: calls }]
      const images: string[] = []
      let mutation: Message | undefined
      const seen = new Set<string>()
      for (const call of calls) {
        signal.throwIfAborted()
        const {name, arguments: raw} = call.function
        const writing = name === 'edit' || name === 'write'
        const key = hooks.revision() + ':' + name + ':' + (name === 'validate' ? '' : raw)
        if (writing && mutation) {
          round.push({ ...mutation, tool_call_id: call.id })
          continue
        }
        if (!writing && seen.has(key)) {
          round.push({ role:'tool', tool_call_id:call.id, content:'同批重复调用，见上方结果。' })
          continue
        }
        seen.add(key)
        hooks.stream('', names[name], '')
        const pictures = await invoke(call, round, calls)
        if (writing) mutation = round.at(-1)
        if (pictures) images.push(...pictures)
      }
      if (images.length) round.push({ role: 'user', content: images.map(url => ({ type: 'image_url', image_url: { url } })) })
      // The editor holds the latest draft. Never resend a long patch or stale reads.
      if (written !== undefined && written !== revision && written === hooks.revision()) {
        for (const previous of rounds) {
          queries.delete(previous)
          reads.delete(previous)
        }
        rounds.length = 0
        round[0].tool_calls = calls.map(c => ['write', 'edit'].includes(c.function.name) && c.function.arguments.length > 500
          ? { ...c, function: { name: c.function.name, arguments: '{}' } } : c)
      }
      rounds.push(round)
    }
  } finally {
    if (!signal.aborted && transient) hooks.preview(hooks.source())
  }
}
