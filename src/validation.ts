import type { Frame, Preview } from 'particle-viewer/src/preview/model.ts'
import type { FormulaInspection } from 'particle-viewer/src/command/formula.ts'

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
          return '第 ' + line + ' 行 ' + call[1] + '(a, b, t) 需要 3 个参数'
        }
        break
      }
    }
  }
}

export function outputError(frame: Frame, tick: number, hint?: string) {
  const output = frame.nonFinite
  if (!output) return
  const fields = output.fields.slice(0, 6).map(({ layer, field }) => layer ? layer.slice(0, 40) + '.' + field : field)
  return [
    'NaN ' + output.nan, 'Inf ' + (output.positiveInfinity + output.negativeInfinity),
    output.floatOverflow && '浮点溢出 ' + output.floatOverflow,
    'tick ' + Number(tick.toFixed(3)), fields.join(', '), hint,
  ].filter(Boolean).join(' · ')
}

export type Validation = { checked: number; error?: string }

// Independent simulation, so seeking to a bad tick never advances the visible
// player. Check both endpoints, allowing empty ticks (delays and fades).
export async function checkTimeline(
  preview: Pick<Preview, 'duration' | 'frame' | 'prepareFrame'>,
  current: () => boolean,
  describe: (error: unknown) => string,
  hint?: string,
  budget = 20_000,
): Promise<Validation> {
  const end = performance.now() + budget
  let checked = 0
  const last = Math.ceil(preview.duration)
  if (!Number.isSafeInteger(last) || last < 0) return { checked, error: '预览时长无效' }
  try {
    let deadline = performance.now() + 8
    while (checked <= last) {
      if (!current()) return { checked, error: '代码已更新，校验取消' }
      if (performance.now() >= end) return { checked, error: '校验超时，已检查 ' + checked + ' 个时间点' }
      const tick = Math.min(checked, preview.duration)
      if (performance.now() >= deadline || preview.prepareFrame?.(tick, deadline) === false) {
        await new Promise(resolve => setTimeout(resolve, 0))
        deadline = performance.now() + 8
        continue
      }
      const error = outputError(preview.frame(tick), tick, hint)
      checked++
      if (error) return { checked, error }
    }
    return { checked }
  } catch (e) {
    return { checked, error: 'tick ' + checked + ' · ' + describe(e) }
  }
}
