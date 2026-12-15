import { complete, estimatedInput, type Connection, type Message, type Model, type Usage } from './api.ts'
import { measureFilmstrip } from './filmstrip-analysis.ts'
import { t } from './i18n.ts'
import { loadSkill } from './skill.ts'
import { message, type Entry } from './types.ts'
import type { Filmstrip, FilmstripOptions } from './viewer-protocol.ts'

export type CreationMode = 'auto' | 'studio' | 'quick'

export function wantsProduction(request: string, existing: boolean, mode: CreationMode) {
  if (/^(?:请问|如何|怎么|为什么|介绍一下|解释一下|what\b|how\b|why\b)/i.test(request.trim())) return false
  if (mode === 'quick' || /只读|只(?:回答|解释|分析|检查|改)|不(?:要|用)?(?:修改|编写|改|写|制作|生成)|怎么用|如何使用|语法是什么|排错|修复|\b(?:explain|debug|fix|read.only|do not edit|don't edit)\b/i.test(request)) return false
  if (existing && /只(?:把|调|替换|修改)|其[余他].{0,5}(?:不变|保持)|保持[其原]|\bonly (?:change|replace|update)\b/i.test(request)) return false
  if (mode === 'studio') return true
  if (existing || /极简|简单|简洁|只需|快速|最小|原版|教程|示例|\b(?:simple|minimal|quick|vanilla|example|tutorial)\b/i.test(request)) return false
  if (/\b(?:ring|circle|spiral|straight line)\b/i.test(request) && !/\b(?:cinematic|detailed|scene|complex|intricate)\b/i.test(request) && request.length < 100) return false
  return /(?:做|画|生成|创作|构建)(?:一|个|座|出|只|条|道|张|幅)|特效|演出|酷炫|炫酷|震撼|大招|自由创作|自主设计|随便做|自由发挥|3d|三维|立体|设计|制作|绘制|场景|动画|粒子画|粒子装置|\b(?:vfx|showcase|create|cinematic|sculpture|design|animation|scene)\b/i.test(request)
    && !/^(?:做|画|生成|制作)?(?:一[个条道])?[^，。]{0,12}(?:圆环|直线|圆圈|螺旋)(?:特效)?[。！!]?$/i.test(request.trim())
}

// Valid PV syntax can still drive a whole rig out of frame. Limit the
// hint to direct seconds (or a simple alias), never rewrite user formulas.
export function timingHint(source: string) {
  const code = source.replace(/\/\*[\s\S]*?\*\/|#[^\n]*/g, comment => comment.replace(/[^\n]/g, ' '))
  const clocks = new Set(['time.s'])
  for (const match of code.matchAll(/\blet\s+(\w+)\s*=\s*time\.s\s*;/g)) clocks.add(match[1])
  const lines: number[] = []
  let formula = ''
  for (const match of code.matchAll(/\bease_in_out\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*([\w.]+)\s*\)/g)) {
    if (!clocks.has(match[3]) || !(Number(match[1]) >= 0 && Number(match[2]) > 1 && Number(match[1]) < Number(match[2]))) continue
    formula ||= match[0].replace(/\s+/g, ' ').slice(0, 100)
    lines.push(code.slice(0, match.index).split('\n').length)
    if (lines.length === 6) break
  }
  return formula ? t('production.easeTime', {lines:lines.join(', '),formula}) : ''
}

export async function productionGuide() {
  const guide = (await loadSkill()).find(file => file.path === 'references/production.md')
  if (!guide) throw new Error(t('skills.missingPath', { path:'references/production.md' }))
  return guide.content
}

type ReviewHooks = {
  stream(text: string, action: string, code: string, reasoning?: string): void
  entry(entry: Omit<Entry, 'id'>): void
  usage(value: Usage, partial?: boolean): void
  filmstrip(options: FilmstripOptions): Promise<Filmstrip>
}

// Pick one treatment in a separate, bounded pass. Only the chosen brief
// survives document edits; rejected concepts do not compete for attention.
export async function selectTreatment(
  connection: Connection, model: Model, user: Entry, primary: string, alternatives: string,
  hooks: ReviewHooks, signal: AbortSignal, current: () => boolean,
) {
  const action = t('production.direct')
  const text = t('production.proposals', {request:user.text,primary,alternatives})
  const refs = user.images ?? []
  const messages: Message[] = [
    {role:'system', content:t('production.director')},
    {role:'user', content:refs.length ? [{type:'text',text}, ...refs.map(url => ({
      type:'image_url' as const, image_url:{url},
    }))] : text},
  ]
  const output = Math.min(8192, model.output, model.context - Math.ceil(estimatedInput(messages, []) * 1.3))
  hooks.stream('', action, '')
  try {
    if (output < 1024) throw new Error(t('agent.contextLimit'))
    const limited = AbortSignal.any([signal, AbortSignal.timeout(120_000)])
    const choice = await complete(connection, {...model,output}, messages, [], limited, () => {}, u => hooks.usage(u,true))
    hooks.usage(choice.usage)
    signal.throwIfAborted()
    if (!current()) throw new Error(t('agent.documentChanged'))
    if (choice.finish !== 'stop' || !choice.text.trim()) throw new Error(t('production.noReview'))
    const selected = choice.text.trim().slice(0, Math.min(3200, Math.floor(model.context * .12)))
    hooks.entry({role:'action',text:action,detail:selected})
    return selected
  } catch (error) {
    signal.throwIfAborted()
    if (!current()) throw new Error(t('agent.documentChanged'))
    hooks.entry({role:'warning',text:action,detail:t('production.skipDirection',{reason:message(error).slice(0,160)})})
    return primary
  }
}

export type ReviewEvidence = { feedback: string; duration: number; strip?: Filmstrip }

function comparison(before: ReviewEvidence, strip: Filmstrip, previous: Filmstrip | undefined) {
  if (!previous) return t('production.unseen', {feedback:before.feedback})
  const matched = previous.view && previous.view === strip.view && previous.times.length === strip.times.length &&
    previous.times.every((time,i) => Math.abs(time - strip.times[i]) < .001)
  return t('production.before', {
    feedback:before.feedback, n:previous.images.length, times:previous.times.map(n => n.toFixed(2)).join(', '),
    view:t(matched ? 'production.sameView' : 'production.differentView'),
  })
}

export async function reviewScene(
  connection: Connection, model: Model, user: Entry, plan: string, stats: string, options: FilmstripOptions,
  hooks: ReviewHooks, signal: AbortSignal, current: () => boolean, previousFeedback?: string, before?: ReviewEvidence, source?: string,
) {
  const check = () => {
    signal.throwIfAborted()
    if (!current()) throw new Error(t('agent.documentChanged'))
  }
  const warn = (error: unknown) => {
    check()
    const detail = t('production.degraded', { reason:message(error).slice(0, 200) })
    hooks.entry({role:'warning', text:t('production.review'), detail})
    return detail
  }
  let strip: Filmstrip | undefined
  if (model.vision) {
    hooks.stream('', t('agent.filmstripRendering', {frames:options.frames}), '')
    try {
      strip = await hooks.filmstrip(options)
      check()
    } catch (error) {
      const result = warn(error)
      if (previousFeedback !== undefined) return {feedback:'', fix:false, result, images:undefined}
    }
  }
  const measurements = strip ? await measureFilmstrip(strip,source) : ''
  check()
  const timing = strip
    ? t('production.times', { times:strip.times.map(time => time.toFixed(2)).join(', ') })
    : t('production.numeric')
  const evidence = [timing, measurements].filter(Boolean).join('\n')
  if (previousFeedback !== undefined && strip) {
    hooks.entry({role:'action',text:t('agent.filmstripAction'),detail:evidence,images:strip.images})
    const result = [previousFeedback && t('production.old',{feedback:previousFeedback}), evidence, t(previousFeedback ? 'production.checkAfter' : 'production.close')].filter(Boolean).join('\n')
    return {feedback:'', fix:false, result, images:strip.images}
  }
  // A tiny silhouette can be caused by either staging or geometry.
  // Inspect the first peak once, in the same request as the main sheets.
  const peak = options.moments?.[0]
  let supplement: Filmstrip | undefined
  if (strip && !before && peak !== undefined && Number.isFinite(peak) && peak >= 0 && model.context >= 32768) {
    hooks.stream('', t('production.inspect'), '')
    try {
      supplement = await hooks.filmstrip({frames:1, start:peak, inspect:true})
    } catch {
      // The regular filmstrip is sufficient if the extra surface is unavailable.
    }
    check()
  }
  const imageNote = supplement ? t('production.crossSection',{time:supplement.times[0].toFixed(2)}) : ''
  const currentImages = supplement && strip ? [...strip.images,...supplement.images] : strip?.images
  const refs = strip ? user.images ?? [] : []
  // Reserve room for current frames and user references first. Old sheets
  // are optional evidence and never sent to the author as current footage.
  const previous = strip && before?.strip && model.context >= 16384 &&
    [...refs, ...before.strip.images, ...strip.images].reduce((sum,url) => sum + url.length,0) < 17 * 1024 * 1024
      ? before.strip : undefined
  const text = [
    refs.length ? t('production.references',{n:refs.length}) : '',
    before ? (strip ? comparison(before, strip, previous) : t('production.unseen',{feedback:before.feedback})) : '',
    before ? t('production.compare') : '',
    t('production.judgeInput', {request:user.text, plan, stats, evidence}),
    imageNote,
  ].filter(Boolean).join('\n')
  const messages: Message[] = [
    {role:'system',content:t('production.judge')},
    {role:'user',content:strip ? [{type:'text',text}, ...[...refs, ...(previous?.images ?? []), ...(currentImages ?? [])].map(url => ({
      type:'image_url' as const, image_url:{url},
    }))] : text},
  ]
  const action = t(previous ? 'production.rehearsal' : strip ? 'production.review' : 'production.metrics')
  hooks.stream('', action, '')
  const output = Math.min(8192, model.output, model.context - Math.ceil(estimatedInput(messages, []) * 1.3))
  try {
    if (output < 256) throw new Error(t('agent.contextLimit'))
    const limited = AbortSignal.any([signal, AbortSignal.timeout(120_000)])
    const review = await complete(connection, {...model,output}, messages, [], limited, () => {}, usage => hooks.usage(usage,true))
    hooks.usage(review.usage)
    check()
    if (review.finish !== 'stop' || !review.text.trim()) throw new Error(t('production.noReview'))
    const feedback = review.text.trim().slice(0, 1400)
    hooks.entry({role:'action', text:action, detail:[feedback, measurements, imageNote].filter(Boolean).join('\n'), images:currentImages})
    const verdict = feedback.match(/\b(FIX|PASS)\b/i)?.[1].toUpperCase()
    return {feedback, strip, images:currentImages, fix:verdict === 'FIX',
      result:[t('production.feedback', {feedback}), measurements, verdict === 'FIX' && imageNote].filter(Boolean).join('\n')}
  } catch (error) {
    return {feedback:'', images:strip?.images, fix:false, result:warn(error)}
  }
}
