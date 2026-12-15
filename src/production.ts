import { complete, estimatedInput, type Connection, type Message, type Model, type Usage } from './api.ts'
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

export async function reviewScene(
  connection: Connection, model: Model, user: Entry, plan: string, stats: string, options: FilmstripOptions,
  hooks: ReviewHooks, signal: AbortSignal, current: () => boolean, previousFeedback?: string,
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
      if (previousFeedback) return {feedback:'', fix:false, result, images:undefined}
    }
  }
  const evidence = strip
    ? t('production.times', { times:strip.times.map(time => time.toFixed(2)).join(', ') })
    : t('production.numeric')
  if (previousFeedback && strip) {
    hooks.entry({role:'action',text:t('agent.filmstripAction'),detail:evidence,images:strip.images})
    const result = [t('production.old',{feedback:previousFeedback}), evidence, t('production.checkAfter')].join('\n')
    return {feedback:'', fix:false, result, images:strip.images}
  }
  const refs = strip ? user.images ?? [] : []
  const text = (refs.length ? t('production.references', {n:refs.length}) + '\n' : '') + t('production.judgeInput', {request:user.text, plan, stats, evidence})
  const messages: Message[] = [
    {role:'system',content:t('production.judge')},
    {role:'user',content:strip ? [{type:'text',text}, ...[...refs, ...strip.images].map(url => ({
      type:'image_url' as const, image_url:{url},
    }))] : text},
  ]
  const action = t(strip ? 'production.review' : 'production.metrics')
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
    hooks.entry({role:'action', text:action, detail:feedback, images:strip?.images})
    const verdict = feedback.match(/\b(FIX|PASS)\b/i)?.[1].toUpperCase()
    return {feedback, images:strip?.images, fix:verdict === 'FIX', result:t('production.feedback', {feedback})}
  } catch (error) {
    return {feedback:'', images:strip?.images, fix:false, result:warn(error)}
  }
}
