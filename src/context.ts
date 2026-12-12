import { language, t } from './i18n.ts'
import { estimatedInput, estimatedTokens, type Message, type Model, type Tool } from './api.ts'
import type { Entry } from './types.ts'

type Turn = { messages: Message[]; cost: number }
const cost = (messages: Message[]) => estimatedInput(messages, []) - 2
const keepTurns = 3
const historyLimit = 12 * 1024
const digestLimit = 1536
const constraint = /不要|不得|禁止|必须|务必|仅|只改|保留|保持|改为|改成|取消|不再|避免|要求|限制|始终|循环|色|秒|#[a-f\d]{6}|\b(?:must|never|keep|only|avoid|instead|without|do not|no longer|seconds?|ticks?|rgb|hsv)\b/i

// Extract only spoken text. Do not promote notes to system instructions, or
// reintroduce code blocks, screenshots, hidden reasoning or tool payloads.
function excerpt(text: string, length: number) {
  const clean = text.replace(/```[\s\S]*?(?:```|$)/g, '…').replace(/\s+/g, ' ').trim()
  if (clean.length <= length) return clean
  const parts = clean.split(/(?<=[。！？；.!?;])\s*/u)
  const key = parts.slice(1, -1).findLast(line => constraint.test(line))
  const side = key ? Math.floor(length / 4) : Math.floor(length / 2)
  const head = clean.slice(0, side).replace(/[\uD800-\uDBFF]$/, '')
  const tail = clean.slice(-side).replace(/^[\uDC00-\uDFFF]/, '')
  return head + '…' + (key ? key.slice(0, side * 2).replace(/[\uD800-\uDBFF]$/, '') + '…' : '') + tail
}

function digest(turns: Turn[], budget: number): Message[] {
  const title = t('agent.historyTitle')
  let left = budget - estimatedTokens(title) - 12
  if (left < 10) return []
  const candidates = turns.map(({ messages }, index) => {
    const question = excerpt(String(messages[0].content), Math.min(160, Math.floor(left * .7)))
    const answer = messages.length > 1 ? excerpt(String(messages.at(-1)!.content), 84) : ''
    const priority = index === turns.length - 1 ? 3 : index === 0 ? 2 : Number(constraint.test(question))
    return { index, question, answer, priority }
  })
  // Reserve space for user corrections first. An older assistant answer must
  // never displace a newer request when the following turn was too big to fit.
  candidates.sort((a, b) => b.priority - a.priority || b.index - a.index)
  const chosen = new Map<string, { index: number; text: string; answer: string }>()
  for (const { index, question, answer } of candidates) {
    if (left < 5) break
    if (!question || chosen.has(question)) continue
    const text = t('agent.historyQuestion', { question })
    const size = estimatedTokens(text) + 2
    if (size > left) continue
    chosen.set(question, { index, text, answer })
    left -= size
  }
  for (const line of chosen.values()) {
    if (!line.answer) continue
    const suffix = t('agent.historyAnswer', { answer: line.answer })
    const size = estimatedTokens(suffix)
    if (size > left) continue
    line.text += suffix
    left -= size
  }
  const lines = Array.from(chosen.values()).sort((a, b) => a.index - b.index).map(c => c.text)
  return lines.length ? [{ role:'user', content:[title, ...lines].join('\n') }] : []
}

// Group at user boundaries, including all intermediate assistant messages.
// The IndexedDB transcript is never rewritten. Reuse the plan across a run.
export function planHistory(history: Entry[]) {
  const turns: Turn[] = []
  let total = 0
  for (const entry of history) {
    if (!entry.text || (entry.role !== 'user' && entry.role !== 'assistant')) continue
    if (entry.role === 'user') turns.push({ messages:[], cost:0 })
    const turn = turns.at(-1)
    if (!turn) continue
    const message: Message = { role:entry.role, content:entry.text }
    turn.messages.push(message)
    const size = cost([message])
    turn.cost += size
    total += size
  }
  const recent = turns.slice(-keepTurns).reverse()
  const recentCost = recent.reduce((n, turn) => n + turn.cost, 0)
  let previous: { budget:number; language: ReturnType<typeof language>; messages:Message[]; compressed:number; cost:number } | undefined
  return {
    reserveRecent(maximum: number) {
      // A turn too large to keep verbatim should only reserve digest space,
      // otherwise it would evict every read but the most recent one.
      let reserved = 0
      for (const turn of recent) {
        if (reserved + turn.cost > maximum) return reserved + Math.min(digestLimit, maximum - reserved)
        reserved += turn.cost
      }
      return reserved
    },
    pack(target: number, maximum: number) {
      // A large recent turn can borrow from the output ceiling if necessary.
      const preferred = Math.max(recentCost + (turns.length > keepTurns ? digestLimit : 0), Math.min(target, historyLimit))
      const budget = Math.max(0, Math.floor(Math.min(maximum, preferred, total)))
      const lang = language()
      if (previous?.budget === budget && previous.language === lang) return previous
      let split = 0
      let left = budget
      if (total > budget) {
        split = turns.length
        while (split > 0 && turns.length - split < keepTurns && turns[split - 1].cost <= left) {
          left -= turns[--split].cost
        }
        // Move the boundary in batches where possible. The next two user
        // requests can then reuse the same digest and verbatim prefix.
        while (split % keepTurns && turns[split - 1].cost + digestLimit <= left) {
          left -= turns[--split].cost
        }
      }
      const notes = split ? digest(turns.slice(0, split), Math.min(digestLimit, left)) : []
      const messages = notes.concat(turns.slice(split).flatMap(turn => turn.messages))
      return previous = { budget, language: lang, messages, compressed:split, cost:cost(messages) }
    },
  }
}

// Record work performed without retaining old source, read permissions,
// screenshot data or tool call IDs. A fresh read is required for edits.
function describeRound(round: Message[]) {
  const calls = round[0]?.tool_calls ?? []
  const items = calls.slice(0, 5).map(({function: fn}, index) => {
    if (['write', 'edit', 'validate'].includes(fn.name)) {
      const result = round[index + 1]?.content
      if (typeof result === 'string') return fn.name + ' ' + excerpt(result, 60)
    }
    if (fn.name !== 'skill') return fn.name
    try { return 'skill ' + excerpt(String(JSON.parse(fn.arguments).query ?? ''), 48) }
    catch { return fn.name }
  })
  const decision = typeof round[0]?.content === 'string' ? excerpt(round[0].content, 82) : ''
  return [decision, ...items].filter(Boolean).join(' · ')
}

export class WorkContext {
  private notes: string[] = []
  private sizes = new WeakMap<Message[], number>()
  private history: ReturnType<typeof planHistory>
  private compressed = 0
  constructor(history: Entry[]) { this.history = planHistory(history) }

  // A generated contact sheet is only for the next model observation.
  // The local chat entry still owns the images for human review.
  retireScreenshots(round?: Message[]) {
    const last = round?.at(-1)
    if (round && last?.role === 'user' && Array.isArray(last.content)) {
      round.pop()
      this.sizes.delete(round)
    }
  }

  reset() {
    this.notes = []
    this.compressed = 0
  }

  pack(base: Message[], tools: Tool[], rounds: Message[][], model: Model, scale: number, forget: (round: Message[]) => void) {
    const fixed = estimatedInput(base, tools)
    const limit = Math.floor((model.context - 128) / scale) - fixed
    const target = Math.floor((model.context - model.output) / scale) - fixed
    const sizes = rounds.map(round => {
      let size = this.sizes.get(round)
      if (size === undefined) {
        size = cost(round)
        this.sizes.set(round, size)
      }
      return size
    })
    let used = sizes.reduce((sum, size) => sum + size, 0)
    const recent = sizes.slice(-2).reduce((sum, size) => sum + size, 0)
    // A usable latest result takes precedence. Older tool rounds should
    // release space before we start sacrificing recent conversation turns.
    const latest = sizes.at(-1) ?? 0
    const oversized = latest > limit && rounds.length > 0
    const hard = limit - this.history.reserveRecent(Math.max(0, limit - latest))
    const allowance = Math.min(hard, Math.max(target, recent))
    if (used > allowance) {
      let remove = 0
      const goal = Math.min(hard, Math.max(Math.floor(target * .65), recent))
      while (used > goal && remove < rounds.length) used -= sizes[remove++]
      for (const round of rounds.splice(0, remove)) {
        const note = describeRound(round)
        if (note) this.notes.push(note)
        forget(round)
        this.compressed++
      }
      this.notes = this.notes.slice(-4)
    }
    const retry: Message[] = oversized ? [{ role:'user', content:
      t('agent.discardedRead') }] : []
    const spare = limit - used - cost(retry)
    const packed = this.history.pack(Math.max(0, target) * .5, spare)
    const remaining = spare - packed.cost
    const notes: Message[] = this.notes.length ? [{ role:'user', content:
      t('agent.operationExcerpts', { notes: this.notes.join('\n') }) }] : []
    const messages = [base[0], ...packed.messages, ...(cost(notes) <= remaining ? notes : []),
      ...base.slice(1), ...rounds.flat(), ...retry]
    return { messages, compressedTurns:packed.compressed, compressedRounds:this.compressed }
  }
}
