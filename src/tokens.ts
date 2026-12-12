// Model window sizes use powers of two. Keep raw integer settings reversible.
export const K = 1024
const M = K * K

export function parseTokenLimit(text: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([km]?)$/i.exec(text.trim())
  if (!match || (!match[2] && match[1].includes('.'))) return
  const unit = match[2].toUpperCase()
  const value = Math.round(Number(match[1]) * (unit === 'M' ? M : unit === 'K' ? K : 1))
  if (Number.isSafeInteger(value) && value > 0) return value
}

export function formatTokenLimit(value: number): string {
  if (!value) return ''
  for (const [unit, suffix] of [[M,'M'],[K,'K']] as const) {
    if (value < unit) continue
    const label = String(Number((value / unit).toFixed(3))) + suffix
    if (parseTokenLimit(label) === value) return label
  }
  return String(value)
}

// Usage counters are ordinary quantities. Their tooltip retains the exact count.
export function compactTokens(total: number): string {
  if (total < 1000) return String(total)
  const millions = total >= 999_950
  return Math.round(total / (millions ? 100_000 : 100)) / 10 + (millions ? 'M' : 'K')
}
