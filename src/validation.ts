import { t } from './i18n.ts'
import type { Frame, Preview } from 'particle-viewer/src/preview/model.ts'
import type { FormulaInspection } from 'particle-viewer/src/command/formula.ts'
import type { Command, ParsedCommand } from 'particle-viewer/src/command/parse.ts'
import { createVisualReview } from './visual-review.ts'

// ParticleViewer accepts some calls with missing parameters. Point at the
// expression only when the evaluator actually reports a non-finite value.
export function formulaHint(source: string, formulas: FormulaInspection[]) {
  for (const formula of formulas) {
    for (const call of formula.source.matchAll(/\b(ease_in_out|ease_linear|ease_out_back)\s*\(/g)) {
      const start = call.index + call[0].length
      let depth = 0
      let count = 1
      for (let i = start; i < formula.source.length; i++) {
        const char = formula.source[i]
        if (char === '(') depth++
        if (char === ',' && depth === 0) count++
        if (char !== ')' || depth-- > 0) continue
        if (count < 3) {
          const line = source.slice(0, formula.from + call.index).split('\n').length
          return t('validation.args', {line, name:call[1]})
        }
        break
      }
    }
  }
}

type FormulaHint = () => string | undefined

export function outputError(frame: Frame, tick: number, hint?: FormulaHint) {
  const output = frame.nonFinite
  if (!output) return
  const fields = output.fields.slice(0, 6).map(({ layer, field }) => layer ? layer.slice(0, 40) + '.' + field : field)
  return [
    'NaN ' + output.nan, 'Inf ' + (output.positiveInfinity + output.negativeInfinity),
    output.floatOverflow && t('validation.overflow', { count:output.floatOverflow }),
    'tick ' + Number(tick.toFixed(3)), fields.join(', '), output.nan && hint?.(),
  ].filter(Boolean).join(' · ')
}

export type Validation = { checked: number; count: number; timedOut?: boolean; error?: string; review?: string; transparent?: boolean; moments?: number[]; bounds?: [number, number, number][] }

export function emptyOutputWarning(command: ParsedCommand, duration: number, count: number, transparent = false) {
  if (duration <= 0 || (count !== 0 && !transparent)) return
  function draws(entry: Command) {
    if (entry.dryrun) return false
    switch (entry.kind) {
      case 'draw':
      case 'compose':
      case 'use':
        return true
      case 'emitter': return Boolean(entry.action)
      case 'control': return entry.op === 'start' || entry.op === 'burst'
      case 'group': return entry.op === 'append'
      case 'runtime': return entry.runtime.op === 'instantiate'
      default: return false
    }
  }
  if (command.kind === 'sequence' ? command.commands.some(entry => draws(entry.command)) : draws(command)) {
    if (transparent) return t('validation.transparent')
    return t('validation.empty')
  }
}

// Use the browser's cooperative scheduler when available, avoiding nested timer
// clamping on long checks while still giving input and rendering a turn.
const scheduler = (globalThis as { scheduler?: { yield?(): Promise<void> } }).scheduler
export function yieldToBrowser() {
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0))
}

// Independent simulation, so seeking to a bad tick never advances the visible
// player. Check both endpoints, allowing empty ticks (delays and fades).
export async function checkTimeline(
  preview: Pick<Preview, 'duration' | 'frame' | 'prepareFrame' | 'camera'>,
  current: () => boolean,
  describe: (error: unknown) => string,
  hint?: FormulaHint,
  budget = 20_000,
  firstFrame?: Frame,
  audit = false,
): Promise<Validation> {
  const start = performance.now()
  const end = start + budget
  let checked = 0
  let count = 0
  let tick = 0
  const { duration } = preview
  const last = Math.ceil(duration)
  if (!Number.isSafeInteger(last) || duration < 0) return { checked, count, error: t('validation.duration') }
  const visual = createVisualReview(duration, preview.camera, audit)
  const timeout = () => ({ checked, count, timedOut:true, error: t('validation.timeout', { checked }) })
  try {
    let deadline = Math.min(start + 8, end)
    while (checked <= last) {
      if (!current()) return { checked, count, error: t('validation.cancelled') }
      const now = performance.now()
      if (now >= end) return timeout()
      tick = Math.min(checked, duration)
      const existing = checked === 0 ? firstFrame : undefined
      if (now >= deadline || (!existing && preview.prepareFrame?.(tick, deadline) === false)) {
        await yieldToBrowser()
        deadline = Math.min(performance.now() + 8, end)
        continue
      }
      const frame = existing ?? preview.frame(tick)
      count = Math.max(count, frame.count)
      const error = outputError(frame, tick, hint)
      checked++
      if (error) return { checked, count, error }
      visual.observe(frame, tick)
    }
    if (performance.now() >= end) return timeout()
    const { review, transparent, bounds } = visual.finish(count)
    const moments = visual.moments()
    return { checked, count, ...(moments.length ? { moments } : {}), ...(review ? { review } : {}), ...(transparent ? { transparent } : {}),
      ...(bounds?.length ? { bounds } : {}) }
  } catch (e) {
    return { checked, count, error: 'tick ' + tick + ' · ' + describe(e) }
  }
}
