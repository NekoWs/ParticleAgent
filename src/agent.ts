import { productionGuide, reviewScene, selectTreatment, timingHint, wantsProduction, type CreationMode, type ReviewEvidence } from './production.ts'
import { language, t } from './i18n.ts'
import { agent } from './locales/agent.ts'
import { complete, estimatedInput, estimatedTokens, type Message, type Model, type Connection, type Tool, type Call, type Usage } from './api.ts'
import { loadSkill, lookupToolHint } from './skill.ts'
import { message, type Entry } from './types.ts'
import { explainIssue, hasIssueLocation, unwrapDocument } from './diagnostics.ts'
import { patch, readPage, type ReadRange } from './patch.ts'
import { defaultFilmstripFrames, maxFilmstripFrames, maxSourceLength, type Filmstrip, type FilmstripOptions } from './viewer-protocol.ts'
import { CycleGuard, mergeEdits } from './tool-plan.ts'
import { WorkContext } from './context.ts'
import { designBrief, syntaxBrief } from './design.ts'

export const system = agent['agent.system'][0]
const text = { type: 'string' }
function tool(name: string, description: string, properties: object, required = Object.keys(properties)): Tool {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }
}
export function modelTools(vision: boolean, exists = false, read = false, long = false, frames = defaultFilmstripFrames) {
  const start = { type: 'integer', minimum: 1 }
  const tools: Tool[] = []
  if (!exists) {
    tools.push(tool('write', t('agent.toolWrite'), { code: text }))
  } else {
    tools.push(long
      ? tool('read', t('agent.toolReadLong'), { find: text, start, column: start }, [])
      : tool('read', t('agent.toolRead'), { start, column: start }, []))
    tools.push(tool('validate', t('agent.toolValidate'), {}))
  }
  tools.push(tool('skill', t('agent.toolSkill'), { query: text, start }, ['query']))
  if (vision) {
    const seconds = { type:'number', minimum:0 }
    tools.push(tool('snapshot', t('agent.toolSnapshot', { frames }), {
      timeline:{type:'boolean'}, frames:{...start, maximum:maxFilmstripFrames}, start:seconds, end:seconds,
    }, []))
  }
  // Append newly authorized actions. Reordering or deleting earlier tool
  // definitions destroys the reusable prefix for many prompt templates.
  if (exists && read) tools.push(tool('edit', t('agent.toolEdit'), {
    changes: { type: 'array', items: { type: 'object', properties: { old: text, through: text, replacement: text }, required: ['old', 'replacement'] } },
  }))
  return tools
}

type Check = { moments?: number[]; error?: string; duration: number; checked?: number; count?: number; warning?: string; review?: string; timedOut?: boolean }
interface Hooks {
  source(): string
  revision(): number
  diagnostic(code: string): string | undefined
  preview(code: string): void
  apply(code: string, reset: boolean, audit: boolean): Promise<Check>
  validate(code: string, audit: boolean): Promise<Check>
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

const actionKeys = new Map<string, keyof typeof agent>([
  ['read', 'agent.actionRead'], ['write', 'agent.actionWrite'], ['edit', 'agent.actionEdit'],
  ['skill', 'agent.actionSkill'], ['snapshot', 'agent.actionSnapshot'], ['validate', 'agent.actionValidate'],
])

function actionName(name: string) {
  if (name === 'inspect') return t('production.inspect')
  if (name === 'plan') return t('production.plan')
  const key = actionKeys.get(name)
  return key ? t(key) : undefined
}

function callArg(arg: unknown, allowEmpty = false) {
  if (typeof arg !== 'string' || (!allowEmpty && !arg.trim())) throw new Error(t('agent.stringArgument'))
  return arg
}

// A plan is descriptive text only. Some models return a list of beats or
// named proposals even when the tool requests a string. Keep their content.
function proposalPart(value: unknown, limit: number) {
  if (value && typeof value === 'object' && Object.keys(value).length)
    value = JSON.stringify(value)
  return callArg(value).trim().slice(0,limit)
}

function taskMessages(user: Entry, source: string, model: Model, error?: string, guidance?: string) {
  if (user.images?.length && !model.vision) throw new Error(t('agent.visionRequired'))
  const info = source.trim() ? t('agent.currentLines', { lines: source.split('\n').length }) +
    (source.length > 3600 ? t('agent.readFindAvailable') : '') +
    (error ? '\n' + t('agent.editorError', { issue: error.slice(0, 480) }) : '') : ''
  const metadata = [guidance, info].filter(Boolean).join('\n')
  const text = metadata ? t('agent.request', { metadata, request: user.text }) : user.text
  const current: Message = { role:'user', content:user.images?.length
    ? [{ type:'text', text }, ...user.images.map(url => ({ type:'image_url' as const, image_url:{url} }))]
    : text }
  return [{ role:'system', content:t('agent.system') } as Message, current]
}

export function initialMessages(history: Entry[], user: Entry, source: string, model: Model, tools: Tool[], error?: string) {
  return new WorkContext(history).pack(taskMessages(user, source, model, error), tools, [], model, 1.3, () => {}).messages
}

export async function runAgent(connection: Connection, model: Model, history: Entry[], user: Entry, hooks: Hooks, signal: AbortSignal, mode: CreationMode = 'auto') {
  const exists = () => !!hooks.source().trim()
  const hadSource = exists()
  const brief = () => designBrief(user.text, hadSource && mode !== 'studio')
  const frameCount = model.filmstripFrames ?? defaultFilmstripFrames
  const studio = !!brief() && wantsProduction(user.text, hadSource, mode)
  const startingRevision = hooks.revision()
  let guide = ''
  if (studio) {
    try { guide = await productionGuide() } catch {
      signal.throwIfAborted()
      guide = syntaxBrief(user.text)
      hooks.entry({role:'warning',text:t('production.plan'),detail:t('production.guideFailed')})
    }
    signal.throwIfAborted()
    if (startingRevision !== hooks.revision()) throw new Error(t('agent.documentChanged'))
    if (estimatedTokens(guide) > model.context * .3) guide = syntaxBrief(user.text)
  }
  let plan = ''
  const reviewed = new Set<string>()
  let duplicateReads = 0
  let needsPolish = false
  let requestedWork = false
  let lastReview = ''
  let previous: ReviewEvidence | undefined
  const availableTools = (read: boolean) => {
    if (studio && !plan) return [tool('plan', t('production.planTool'), { concept:text, structure:text, beats:text, alternatives:text })]
    const tools = modelTools(model.vision, exists(), read, hooks.source().length > 3600, frameCount)
    if (studio && exists()) {
      tools[0].function.description = t('production.read')
      if (model.vision) tools.push(tool('inspect', t('production.inspectHelp'), { time:{type:'number',minimum:0} }))
    }
    return tools
  }
  const rounds: Message[][] = []
  // The artist often needs to read the code before it can act on a photo.
  // Keep only the newest sheet on this revision in roomy studio sessions.
  const keepFootage = studio && model.vision && model.context >= 32768
  const context = new WorkContext(history)
  const reads = new Map<Message[], (ReadRange & { revision: number })[]>()
  const queries = new Map<Message[], Set<string>>()
  let permitted: ReadRange[] = []
  let revision = hooks.revision()
  let prefix: { revision: number; language: ReturnType<typeof language>; messages: Message[] } | undefined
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
    let action = actionName(name) ?? t('agent.unknownTool')
    let result = ''
    let pictures: string[] | undefined
    let reviewImages: string[] | undefined
    let recorded = false
    let detail = ''
    let failed = false
    let warning = false
    try {
      const args = (name === 'edit' || name === 'write' ? mergeEdits(calls) : undefined) ?? JSON.parse(call.function.arguments || '{}')
      const line = Number.isSafeInteger(args.start) && args.start > 0 ? args.start : 1
      if (name === 'plan' && studio && !plan) {
        plan = [args.concept, args.structure, args.beats].map(value => proposalPart(value, 1100)).join('\n')
        detail = plan
        const candidates = args.alternatives
        const alternatives = typeof candidates === 'string' ? candidates.trim().slice(0,1700) :
          candidates && typeof candidates === 'object' && Object.keys(candidates).length ? proposalPart(candidates,1700) : ''
        if (alternatives && model.context >= 8192) {
          hooks.entry({role:'action',text:action,detail:plan + '\n' + alternatives})
          recorded = true
          plan = await selectTreatment(connection, model, user, plan, alternatives, hooks, signal, () => hooks.revision() === revision)
        }
        result = (alternatives ? t('production.direction',{plan}) + '\n' : '') +
          t(hadSource ? 'production.existing' : 'production.planned')
        prefix = undefined
      } else if (name === 'skill') {
        detail = callArg(args.query)
        const key = detail.trim().toLowerCase() + ':' + line
        if (queries.get(round)?.has(key) || rounds.some(previous => queries.get(previous)?.has(key))) result = t('agent.queryAlreadyReturned')
        else {
          result = lookupToolHint(await loadSkill(), detail, line > 1 ? line : undefined)
          if ([...rounds, round].some(r => r.some(m => m.role === 'tool' && m.content === result)))
            result = t('agent.querySameResult')
          if (!queries.has(round)) queries.set(round, new Set())
          queries.get(round)!.add(key)
        }
      } else if (name === 'read') {
        const code = hooks.source()
        const column = Number.isSafeInteger(args.column) && args.column > 0 ? args.column : 1
        const find = args.find ? callArg(args.find) : undefined
        let page = readPage(code, line, column, studio && !find ? 24000 : 3600, find)
        if (estimatedTokens(page.content) > readBudget) page = readPage(code, line, column, readBudget, find)
        const { from, to, content } = page
        const duplicate = hooks.revision() === revision && permitted.some(range => range.from <= from && range.to >= to)
        if (!duplicate) reads.set(round, [...reads.get(round) ?? [], { from, to, revision: hooks.revision() }])
        if (duplicate) duplicateReads++
        const issue = hooks.diagnostic(code)
        result = (issue ? t('agent.editorError', { issue: explainIssue(code, issue).slice(0, 480) }) + '\n' : '') +
          (duplicate ? t('agent.readDuplicate') : content || t('agent.readEmpty'))
        detail = find ? t('agent.readLocate', { find: find.slice(0, 64) }) : t('agent.readStart', { line })
      } else if (name === 'inspect' && studio && model.vision && exists()) {
        const time = args.time
        if (!Number.isFinite(time) || time < 0) throw new Error(t('agent.filmstripTimeBounds'))
        const strip = await hooks.filmstrip({frames:1, start:time, inspect:true})
        pictures = strip.images
        detail = result = t('production.inspected', {time:strip.times[0].toFixed(2)})
      } else if (name === 'snapshot' && model.vision) {
        if (args.timeline === true || args.frames !== undefined || args.start !== undefined || args.end !== undefined) {
          action = t('agent.filmstripAction')
          const { frames = frameCount, start, end } = args
          if (!Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames)
            throw new Error(t('agent.filmstripFrameBounds', { max: maxFilmstripFrames }))
          if ([start,end].some(n => n !== undefined && (!Number.isFinite(n) || n < 0)) || (end !== undefined && end <= (start ?? 0)))
            throw new Error(t('agent.filmstripTimeBounds'))
          hooks.stream('', t('agent.filmstripRendering', { frames }), '')
          const strip = await hooks.filmstrip({ frames, start, end })
          pictures = strip.images
          detail = t('agent.filmstripDetail', { frames, images: pictures.length, start: strip.times[0].toFixed(2), end: strip.times.at(-1)!.toFixed(2) })
          result = t('agent.filmstripResult', { detail })
        } else {
          pictures = [await hooks.capture()]
          detail = result = t('agent.snapshotDetail')
        }
      } else if (name === 'write' || name === 'edit' || name === 'validate') {
        const writing = name !== 'validate'
        if (hooks.revision() !== revision && (writing || written !== hooks.revision())) throw new Error(t('agent.documentChanged'))
        const source = hooks.source()
        if (name === 'write' && source.trim()) throw new Error(t('agent.writeNeedsEmpty'))
        const code = name === 'validate' ? source : name === 'write'
          ? unwrapDocument(callArg(args.code)) : patch(source, args.changes, permitted)
        if (code.length > maxSourceLength) throw new Error(t('agent.codeTooLong'))
        if (writing) {
          if (failedDrafts.includes(code)) throw new Error(t('agent.failedDraft'))
          wrote = true
          transient = false
          verified = undefined
          rejected = ''
          receipt = undefined
        }
        hooks.stream('', t('agent.checking'), '')
        const cached = !writing && receipt?.version === hooks.revision() && !hooks.diagnostic(code) ? receipt.check : undefined
        const checking = cached ?? (writing ? hooks.apply(code, name === 'write', studio) : hooks.validate(code, studio))
        const version = hooks.revision()
        if (writing) written = version
        const check = await checking
        signal.throwIfAborted()
        if (hooks.revision() !== version || hooks.source() !== code) throw new Error(t('agent.documentChanged'))
        error = rejected || check.error || (check.checked === Math.ceil(check.duration) + 1 ? '' : t('agent.incompleteValidation'))
        failed = !!error
        if (writing) {
          misses = 0
          if (check.error && (check.checked !== undefined || hasIssueLocation(check.error)) && !check.timedOut) {
            failedDrafts.push(code)
            if (failedDrafts.length > 4) failedDrafts.shift()
          }
          if (!failed) failedDrafts.length = 0
        }
        if (!failed) receipt = { version, check }
        if (!failed && written === version) verified = version
        const summary = name === 'edit' ? t('agent.editSummary', { count: args.changes.length }) : t('agent.writeSummary', { count: code.split('\n').length })
        const peak = check.count === undefined ? '' : t('agent.particlePeak', { count: check.count })
        warning = !!check.warning
        detail = error || (check.warning ? t('agent.warningDetail', { warning: check.warning }) : t('agent.passedDetail', { summary, checked: check.checked!, peak }))
        const next = studio ? '\n' + t(reviewed.size >= 3 ? 'production.close' : 'production.verified') : brief() ? t('agent.checkDesign') : t('agent.checkedNext')
        result = error ? t('agent.validationFailure', { issue: explainIssue(code, error).slice(0, 480) })
          : t('agent.validationResult', { status: t(warning ? 'agent.previewWarning' : 'agent.previewPassed'), duration: check.duration, peak }) +
            (check.review && brief() ? '\n' + check.review : '') +
            (check.warning ? t('agent.validationWarning', { warning: check.warning }) : '')
        if (!error && studio) {
          const timing = timingHint(code)
          if (timing) {
            warning = true
            detail += '\n' + timing
            result += '\n' + timing
          }
        }
        const stats = result
        if (!error && !check.warning && writing) result += next
        if (studio && !failed && writing) {
          needsPolish = false
          const independent = reviewed.size < 3 && !reviewed.has(code)
          // Later revisions still need fresh footage. Return it on this
          // tool call without adding a judge request or another author round.
          if ((independent || model.vision) && check.duration > 0) {
            if (independent) reviewed.add(code)
            hooks.entry({ role: warning ? 'warning' : 'action', text: action, detail })
            recorded = true
            const sampleTimes = independent && previous?.duration === check.duration ? previous.strip?.times : undefined
            const verdict = await reviewScene(connection, model, user, plan, stats,
              {frames:frameCount, moments:check.moments, sampleTimes}, hooks, signal,
              () => hooks.revision() === version && hooks.source() === code, independent ? undefined : lastReview, previous, code)
            if (verdict.feedback) previous = {feedback:verdict.feedback, duration:check.duration, strip:verdict.strip}
            if (verdict.fix || !verdict.feedback) reviewImages = verdict.images
            lastReview = verdict.fix ? verdict.feedback : ''
            needsPolish = verdict.fix
            result += '\n' + verdict.result
          }
        }
      } else throw new Error(t('agent.toolUnavailable'))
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
    if (!recorded || failed) hooks.entry({ role: failed ? 'error' : warning ? 'warning' : 'action', text: action, detail, ...(pictures ? { images:pictures } : {}) })
    if (misses >= 4) throw new Error(t('agent.mutationMissLimit'))
    round.push({ role: 'tool', tool_call_id: call.id, content: result })
    return pictures ?? reviewImages
  }

  try {
    while (true) {
      signal.throwIfAborted()
      if (revision !== hooks.revision() && written !== hooks.revision()) {
        if (studio) throw new Error(t('agent.documentChanged'))
        rounds.length = 0
        reads.clear()
        queries.clear()
        context.reset()
        failedDrafts.length = 0
        misses = 0
      }
      revision = hooks.revision()
      const ranges = () => rounds.flatMap(r => reads.get(r) ?? []).filter(r => r.revision === revision).sort((a, b) => a.from - b.from)
      let tools = availableTools(ranges().length > 0)
      const issue = hooks.diagnostic(hooks.source())
      // Keep history and the task introduction byte-identical between tool
      // calls. Fresh diagnostics are appended in tool results, never spliced in.
      const lang = language()
      if (prefix?.revision !== revision || prefix.language !== lang) {
        const design = brief()
        const guidance = studio
          ? [plan ? t('production.remember', {plan}) : t('production.start'), plan && !wrote ? guide : '',
              plan && !wrote ? t('production.build') : '', lastReview && error ? t('production.old', {feedback:lastReview}) : '']
              .filter(Boolean).join('\n')
          : design && verified !== revision
          ? design + (exists() && !error ? '' : '\n' + syntaxBrief(user.text)) : ''
        const messages = taskMessages(user, hooks.source(), model, rounds.length ? undefined : issue, guidance)
        prefix = { revision, language: lang, messages }
      }
      const base = prefix.messages
      const { messages, compressedTurns, compressedRounds } = context.pack(base, tools, rounds, model, budgetScale, removed => {
        reads.delete(removed)
        queries.delete(removed)
      })
      const usageWithContext = (usage: Usage) => compressedTurns || compressedRounds
        ? { ...usage, compressedTurns, compressedRounds } : usage
      permitted = ranges()
      tools = availableTools(permitted.length > 0)
      // If the entire document is still present, repeated reads cannot add
      // evidence. Focus on the patch or delivery until the revision changes.
      const covered = permitted.reduce((end, r) => r.from <= end ? Math.max(end, r.to) : end, 0)
      if (studio && exists() && covered === hooks.source().length && (duplicateReads >= 2 || (error && rounds.length > 4))) {
        tools = tools.filter(tool => tool.function.name === 'edit')
        messages.push({role:'user',content:t('production.focus')})
      }
      const estimate = estimatedInput(messages, tools)
      const available = model.context - Math.ceil(estimate * budgetScale)
      if (available < 128) throw new Error(t('agent.contextLimit'))
      hooks.stream('', '', '', '')
      let lastParse = -Infinity
      let partial = ''
      const empty = !exists()
      const completion = await complete(connection, { ...model, output: Math.min(available, model.output) }, messages, tools, signal, delta => {
        if (signal.aborted) return
        const current = delta.calls.at(-1)?.function
        const action = current ? actionName(current.name) : undefined
        if (action && !hasAnswer && !delta.text.trim()) {
          reply(t('agent.actionPreface', { action }))
        }
        if (current?.name === 'write' && empty && performance.now() - lastParse >= 50) {
          lastParse = performance.now()
          partial = partialCode(current.arguments)
        }
        const code = current?.name === 'write' ? partial : ''
        hooks.stream(error || hooks.revision() !== revision ? '' : delta.text, action ?? '', code, delta.reasoning ?? '')
        if (code && hooks.revision() === revision && Date.now() - lastPreview > 420) {
          lastPreview = Date.now()
          const completeLines = code.slice(0, code.lastIndexOf('\n') + 1).trimEnd().replace(/\\$/, '')
          if (/\brender\b/.test(completeLines)) {
            const depth = completeLines.split('{').length - completeLines.split('}').length
            if (depth >= 0 && depth < 30) {
              transient = true
              hooks.preview(unwrapDocument(completeLines) + '\n' + '}'.repeat(depth))
            }
          }
        }
      }, usage => hooks.usage(usageWithContext(usage), true))
      signal.throwIfAborted()
      hooks.usage(usageWithContext(completion.usage))
      if (studio && hooks.revision() !== revision) throw new Error(t('agent.documentChanged'))
      if (!keepFootage) context.retireScreenshots(rounds.at(-1))
      // Some providers count prior reasoning in the next prompt. A transient
      // surcharge is not a new chars/token ratio for every later read.
      budgetScale = Math.max(budgetScale, Math.min(2.5, completion.usage.input / estimate * 1.08))
      const { text, calls, finish } = completion
      hooks.stream('', '', '')
      if (finish === 'length') {
        if (!clipped && (calls.some(c => ['edit','write'].includes(c.function.name)) || (brief() && !wrote && !text.trim())) && available >= model.output) {
          clipped = true
          rounds.push([{ role: 'user', content: t('agent.outputRetry', { replacement: exists() ? t('agent.outputRetryRange') : '' }) }])
          continue
        }
        throw new Error(t('agent.outputLimit'))
      }
      if (!['stop','tool_calls','function_call'].includes(finish))
        throw new Error(t('agent.abnormalFinish', { finish: finish.slice(0, 60) }))
      if (!calls.length) {
        if (finish !== 'stop') throw new Error(t('agent.incompleteCall'))
        if (!wrote && revision !== hooks.revision()) throw new Error(t('agent.replyStale'))
        if (wrote) error ||= verified !== hooks.revision() ? t('agent.versionUnverified') : hooks.diagnostic(hooks.source()) ?? ''
        if (error && attempted) {
          if (wrote && written !== hooks.revision()) return { wrote, error }
          if (retries++ >= 1) return { wrote, error }
          rounds.push([{ role: 'user', content: t('agent.validationRetry', { error: error.slice(0, 320) }) }])
          continue
        }
        if (studio && !wrote && !attempted && !requestedWork) {
          requestedWork = true
          rounds.push([{role:'user',content:t(plan ? 'production.needsWork' : 'production.needsPlan')}])
          continue
        }
        if (studio && wrote && !error && needsPolish) {
          needsPolish = false
          rounds.push([{role:'user',content:t('production.fix')}])
          continue
        }
        if (studio && !wrote && !attempted) return {wrote:false,error:t('production.noDraft')}
        if (!text.trim()) throw new Error(t('agent.emptyCompletion'))
        reply(text, completion.reasoning)
        return { wrote, error }
      }
      reply(text, completion.reasoning)
      if (!hasAnswer) reply(t('agent.actionPreface', { action: actionName(calls[0].function.name) ?? t('agent.actionFallback') }))
      cycles.observe(calls, revision)
      const planning = studio && !plan
      const reading = calls.filter(c => c.function.name === 'read').length
      const round: Message[] = [{ role: 'assistant', content: text || null, tool_calls: calls }]
      if (reading) {
        const overhead = estimatedInput([...base, ...round], availableTools(true)) + 180 +
          reading * (48 + estimatedTokens(issue?.slice(0, 480) ?? ''))
        readBudget = Math.max(128, Math.floor((model.context / budgetScale - overhead - 256) / reading))
      }
      const images: string[] = []
      let mutation: Message | undefined
      const seen = new Set<string>()
      for (const call of calls) {
        signal.throwIfAborted()
        const {name, arguments: raw} = call.function
        const writing = name === 'edit' || name === 'write'
        if (planning && name !== 'plan') {
          round.push({role:'tool', tool_call_id:call.id, content:t('production.needsPlan')})
          continue
        }
        const key = hooks.revision() + ':' + name + ':' + (name === 'validate' ? '' : raw)
        if (writing && mutation) {
          round.push({ ...mutation, tool_call_id: call.id })
          continue
        }
        if (!writing && seen.has(key)) {
          round.push({ role:'tool', tool_call_id:call.id, content:t('agent.duplicateCall') })
          continue
        }
        seen.add(key)
        hooks.stream('', actionName(name) ?? '', '')
        const capturedRevision = hooks.revision()
        const pictures = await invoke(call, round, calls)
        // A batched inspect(A) + edit(B) must not present A as footage of B.
        if (hooks.revision() !== capturedRevision) images.length = 0
        if (writing) mutation = round.at(-1)
        if (pictures) images.push(...pictures)
      }
      if (images.length) {
        if (keepFootage) for (const older of rounds) context.retireScreenshots(older)
        round.push({ role: 'user', content: images.map(url => ({ type: 'image_url', image_url: { url } })) })
      }
      // The editor holds the latest draft. Never resend a long patch or stale reads.
      if (written !== undefined && written !== revision && written === hooks.revision()) {
        for (const previous of rounds) {
          queries.delete(previous)
          reads.delete(previous)
        }
        rounds.length = 0
        context.reset()
        budgetScale = 1.3
        duplicateReads = 0
        round[0].tool_calls = calls.map(c => ['write', 'edit'].includes(c.function.name) && c.function.arguments.length > 500
          ? { ...c, function: { name: c.function.name, arguments: '{}' } } : c)
      }
      rounds.push(round)
    }
  } finally {
    if (!signal.aborted && transient) hooks.preview(hooks.source())
  }
}
