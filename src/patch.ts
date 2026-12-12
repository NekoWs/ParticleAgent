export type ReadRange = { from: number; to: number }
export type Change = { old: string; replacement: string }

// Ranges are offsets in the exact editor snapshot. Pagination labels are
// metadata, never editable text. A column cursor also handles single-line files.
export function readPage(source: string, start = 1, column = 1) {
  let from = 0
  for (let line = 1; line < start; line++) {
    const next = source.indexOf('\n', from)
    if (next < 0) throw new Error('起始行超出文档')
    from = next + 1
  }
  const end = source.indexOf('\n', from)
  from += column - 1
  if (from > (end < 0 ? source.length : end)) throw new Error('起始列超出该行')
  const limit = Math.min(from + 3600, source.length)
  let to = limit
  let more = ''
  if (limit < source.length) {
    const boundary = source.lastIndexOf('\n', limit - 1)
    if (boundary >= from) to = boundary + 1
    else if (/[\uD800-\uDBFF]/.test(source[to - 1])) to--
    const nextLine = start + source.slice(from, to).split('\n').length - 1
    more = '\n…继续 read start=' + nextLine + (boundary < from ? ', column=' + (column + to - from) : '')
  }
  return { from, to, content: source.slice(from, to) + more }
}

export function patch(source: string, changes: Change[], ranges: ReadRange[]) {
  if (!ranges.length) throw new Error('请先 read 当前版本，再 edit')
  if (!Array.isArray(changes) || !changes.length || changes.length > 64) throw new Error('changes 需包含 1 至 64 处修改')
  const edits = changes.map(change => {
    if (!change || typeof change.old !== 'string' || !change.old || typeof change.replacement !== 'string')
      throw new Error('请提供原文 old 与替换文本 replacement')
    const from = source.indexOf(change.old)
    if (from < 0) throw new Error('未找到片段，请 read 核对')
    if (from !== source.lastIndexOf(change.old)) throw new Error('匹配多处，请扩大原片段')
    const to = from + change.old.length
    let cursor = from
    for (const range of ranges) if (range.from <= cursor) cursor = Math.max(cursor, range.to)
    if (cursor < to) throw new Error('原文超出已读范围，请先 read 对应行')
    return { from, to, value: change.replacement }
  }).sort((a, b) => a.from - b.from)
  let cursor = 0
  let code = ''
  for (const edit of edits) {
    if (edit.from < cursor) throw new Error('片段重叠，请合并修改')
    code += source.slice(cursor, edit.from) + edit.value
    cursor = edit.to
  }
  code += source.slice(cursor)
  if (code === source) throw new Error('代码没有变化，请检查修改')
  if (!code.trim()) throw new Error('不能删除全部代码')
  return code
}
