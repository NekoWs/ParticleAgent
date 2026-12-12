import { t } from './i18n.ts'
import type { Call } from './api.ts'

// Multiple edits in one assistant response all refer to the same snapshot.
// Validate and apply them as one transaction, but answer every tool_call_id.
export function mergeEdits(calls: Call[]) {
  const writes = calls.filter(c => c.function.name === 'edit' || c.function.name === 'write')
  if (writes.length < 2) return
  if (writes.some(c => c.function.name !== 'edit')) throw new Error(t('agent.mixedWrites'))
  const changes = writes.flatMap(c => {
    const parsed = JSON.parse(c.function.arguments)
    if (!Array.isArray(parsed?.changes) || !parsed.changes.length) throw new Error(t('agent.editArray'))
    return parsed.changes
  })
  return { changes }
}

function signature(call: Call) {
  const { name, arguments: raw } = call.function
  try {
    const args = JSON.parse(raw || '{}')
    if (name === 'read') return [name, args.start || 1, args.column || 1, args.find || '']
    if (name === 'skill') return [name, args.query?.trim().toLowerCase(), args.start || 1]
    if (name === 'validate') return [name]
    return [name, args]
  } catch { return [name, raw] }
}

// Bound the history of repeated, unproductive requests, not the task length.
// A changed document makes a repeated tool call meaningful again.
export class CycleGuard {
  private history: string[] = []
  private revision?: number

  observe(calls: Call[], revision: number) {
    if (this.revision !== revision) this.history = []
    this.revision = revision
    const list = this.history
    list.push(JSON.stringify(calls.map(signature)))
    if (list.length > 12) list.shift()
    for (let width = 1; width <= 4 && width * 3 <= list.length; width++) {
      const block = list.slice(-width)
      if (block.every((item, i) => item === list.at(i - 2 * width) && item === list.at(i - 3 * width)))
        throw new Error(t('agent.cycleStopped'))
    }
  }
}
