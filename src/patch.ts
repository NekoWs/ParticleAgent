export type ReadRange = { from: number; to: number }
export type Change = { old: string; through?: string; replacement: string }

// Ranges are offsets in the exact editor snapshot. Pagination labels are
// metadata, never editable text. A column cursor also handles single-line files.
export function readPage(source: string, start = 1, column = 1, limitChars = 3600, find?: string) {
  let from = 0
  for (let line = 1; line < start; line++) {
    const next = source.indexOf('\n', from)
    if (next < 0) throw new Error('起始行超出文档')
    from = next + 1
  }
  const end = source.indexOf('\n', from)
  from += column - 1
  if (from > (end < 0 ? source.length : end)) throw new Error('起始列超出该行')
  if (/[\uDC00-\uDFFF]/.test(source[from])) throw new Error('起始列切断了字符，请前移一列')
  if (find) {
    if (find.length > limitChars) throw new Error('定位文本太长，请缩短 find')
    const hit = source.indexOf(find, from)
    if (hit < 0) throw new Error('未找到该原文，请缩短 find 或按行读取')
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
    const more = another < 0 ? '' : '，另有匹配，可指定 start 和 column'
    return { from, to, content: '匹配第 ' + line + ' 行' + more + '\n' + source.slice(from, to) }
  }
  const limit = Math.min(from + limitChars, source.length)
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

function unique(source: string, value: string) {
  const at = source.indexOf(value)
  if (at < 0) throw new Error('未找到片段，请核对已读原文')
  if (at !== source.lastIndexOf(value)) throw new Error('匹配多处，请扩大原片段')
  return at
}

export function patch(source: string, changes: Change[], ranges: ReadRange[]) {
  if (!ranges.length) throw new Error('请先 read 当前版本，再 edit')
  if (!Array.isArray(changes) || !changes.length || changes.length > 64) throw new Error('changes 需包含 1 至 64 处修改')
  const edits = changes.map(change => {
    if (!change || typeof change.old !== 'string' || !change.old || typeof change.replacement !== 'string')
      throw new Error('请提供原文 old 与替换文本 replacement')
    const from = unique(source, change.old)
    let to = from + change.old.length
    if (change.through !== undefined) {
      if (typeof change.through !== 'string' || !change.through.trim()) throw new Error('through 必须是非空的末尾原文')
      const last = unique(source, change.through)
      if (last < to) throw new Error('through 必须位于 old 之后')
      to = last + change.through.length
    }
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
