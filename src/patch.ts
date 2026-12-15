import { t } from './i18n.ts'
export type ReadRange = { from: number; to: number }
export type Change = { old: string; through?: string; replacement: string }

// Ranges are offsets in the exact editor snapshot. Pagination labels are
// metadata, never editable text. A column cursor also handles single-line files.
export function readPage(source: string, start = 1, column = 1, limitChars = 3600, find?: string) {
  let from = 0
  for (let line = 1; line < start; line++) {
    const next = source.indexOf('\n', from)
    if (next < 0) throw new Error(t('agent.lineOutOfBounds'))
    from = next + 1
  }
  const end = source.indexOf('\n', from)
  from += column - 1
  if (from > (end < 0 ? source.length : end)) throw new Error(t('agent.columnOutOfBounds'))
  if (/[\uDC00-\uDFFF]/.test(source[from])) throw new Error(t('agent.splitCharacter'))
  if (find) {
    if (find.length > limitChars) throw new Error(t('agent.findTooLong'))
    const hit = source.indexOf(find, from)
    if (hit < 0) throw new Error(t('agent.findMissing'))
    const lineStart = hit === 0 ? 0 : source.lastIndexOf('\n', hit - 1) + 1
    const lineEnd = source.indexOf('\n', hit + find.length)
    // Return the matching line plus a small amount of surrounding code. A hit
    // inside a minified command should not require paging through its prefix.
    const before = lineStart > 0 ? source.lastIndexOf('\n', lineStart - 2) + 1 : 0
    const after = lineEnd < 0 ? -1 : source.indexOf('\n', lineEnd + 1)
    from = Math.max(from, hit - Math.floor(limitChars / 3), hit + find.length - limitChars, before)
    if (/[\uDC00-\uDFFF]/.test(source[from])) from++
    let to = Math.min(from + limitChars, after < 0 ? source.length : after)
    if (/[\uD800-\uDBFF]/.test(source[to - 1])) to--
    const line = source.slice(0, hit).split('\n').length
    const another = source.indexOf(find, hit + 1)
    const more = another < 0 ? '' : t('agent.findMultiple')
    return { from, to, content: t('agent.findLine', { line, more }) + source.slice(from, to) }
  }
  const limit = Math.min(from + limitChars, source.length)
  let to = limit
  let more = ''
  if (limit < source.length) {
    const boundary = source.lastIndexOf('\n', limit - 1)
    if (boundary >= from) to = boundary + 1
    else if (/[\uD800-\uDBFF]/.test(source[to - 1])) to--
    const nextLine = start + source.slice(from, to).split('\n').length - 1
    more = t('agent.readContinued', { line: nextLine }) + (boundary < from ? ', column=' + (column + to - from) : '')
  }
  return { from, to, content: source.slice(from, to) + more }
}

// A near match is only a diagnostic. Never expand the read authorization
// or apply an approximate replacement to a generated document.
function nearMatch(source: string, value: string, ranges: ReadRange[]) {
  const prefix = value.trimStart().slice(0, 120)
  for (let size = prefix.length; size >= 7; size = Math.floor(size * .7)) {
    const start = source.indexOf(prefix.slice(0, size))
    if (start < 0) continue
    if (source.indexOf(prefix.slice(0, size), start + 1) !== -1) break
    let end = start + size
    while (end < source.length && end - start < prefix.length && source[end] === prefix[end - start]) end++
    const range = ranges.find(r => r.from <= start && end <= r.to)
    if (!range) return ''
    const from = Math.max(range.from, source.lastIndexOf('\n', start - 1) + 1, end - 95)
    return '\n' + t('production.nearby', {
      line:source.slice(0, from).split('\n').length, source:source.slice(from, Math.min(range.to, end + 105)),
    })
  }
  return ''
}

function unique(source: string, value: string, ranges: ReadRange[], index: number, field: 'old' | 'through') {
  const at = source.indexOf(value)
  if (at >= 0 && at === source.lastIndexOf(value)) return at
  const reason = t(at < 0 ? 'agent.patchMissing' : 'agent.patchAmbiguous')
  const which = t('production.patch', {index:index+1, field, anchor:JSON.stringify(value.slice(0, 64))})
  throw new Error(reason + '\n' + which + (at < 0 ? nearMatch(source, value, ranges) : ''))
}

export function patch(source: string, changes: Change[], ranges: ReadRange[]) {
  if (!ranges.length) throw new Error(t('agent.patchNeedsRead'))
  if (!Array.isArray(changes) || !changes.length || changes.length > 64) throw new Error(t('agent.patchSize'))
  const edits = changes.map((change, index) => {
    if (!change || typeof change.old !== 'string' || !change.old || typeof change.replacement !== 'string')
      throw new Error(t('agent.patchArguments'))
    const from = unique(source, change.old, ranges, index, 'old')
    let to = from + change.old.length
    if (change.through !== undefined) {
      if (typeof change.through !== 'string' || !change.through.trim()) throw new Error(t('agent.patchThroughEmpty'))
      const last = unique(source, change.through, ranges, index, 'through')
      if (last < to) throw new Error(t('agent.patchThroughOrder'))
      to = last + change.through.length
    }
    let cursor = from
    for (const range of ranges) if (range.from <= cursor) cursor = Math.max(cursor, range.to)
    if (cursor < to) throw new Error(t('agent.patchUnread'))
    return { from, to, value: change.replacement }
  }).sort((a, b) => a.from - b.from)
  let cursor = 0
  let code = ''
  for (const edit of edits) {
    if (edit.from < cursor) throw new Error(t('agent.patchOverlap'))
    code += source.slice(cursor, edit.from) + edit.value
    cursor = edit.to
  }
  code += source.slice(cursor)
  if (code === source) throw new Error(t('agent.patchUnchanged'))
  if (!code.trim()) throw new Error(t('agent.patchEmpty'))
  return code
}
