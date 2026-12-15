import { t } from './i18n.ts'
// Hints supplement an actual Viewer diagnostic. They never replace parsing or
// authorize editing beyond the document ranges returned by read.
export const hasIssueLocation = (issue: string) => /第\s*\d+\s*行|\bline\s+\d+\b/i.test(issue)

export function explainIssue(source: string, issue: string) {
  const at = issue.match(/第\s*(\d+)\s*行[，, ]+第\s*(\d+)\s*列|\bline\s+(\d+)[, ]+column\s+(\d+)/i)
  if (!at) return issue
  const line = source.split('\n')[Number(at[1] ?? at[3]) - 1]
  if (!line) return issue
  const column = Number(at[2] ?? at[4]) - 1
  const left = line.slice(Math.max(0, column - 60), column)
  const right = line.slice(column, column + 60)
  const hint = (text: string) => t('agent.hintSeparator', { issue, text })
  if (/^\s*pos(?:ition)?\b/.test(right) && /let\/color\/alpha|look/i.test(issue))
    return hint(t('production.hintPos'))
  if (/^\s*#/.test(right) || /[“"']#[”"']/.test(issue)) return hint(t('agent.hintComment'))
  if (/(?:需要 |\bexpected )["'“]?(?:at)\b/i.test(issue) && /\bparticle compose\b/.test(left))
    return hint(t('agent.hintAt'))
  if (/radius\s*$/.test(left) && !right.startsWith('('))
    return hint(t('agent.hintRadius'))
  if (/^\s*life\b/.test(right) && source.includes('particle compose') && /多余|\b(?:trailing|extra|unexpected)\b/i.test(issue))
    return hint(t('agent.hintTrailingLife'))
  if (/^\s*life\b/.test(right) && source.includes('particle compose'))
    return hint(t('agent.hintNestedLife'))
  if (/\bdraw\s*$/.test(left) && /^\s*points?\b/.test(right))
    return hint(t('agent.hintPoint'))
  if (/\bsize\s*$/.test(left))
    return hint(t('agent.hintSize'))
  if (/^\s*(style|glow|texture)\b/.test(right) && /render/.test(left))
    return hint(t('agent.hintAppearance'))
  if (/(?:需要 |\bexpected )["'“]?look\b/i.test(issue))
    return hint(t('agent.hintDrawTail'))
  if (/\bif\b/.test(left + right))
    return hint(t('agent.hintCondition'))
  return t('agent.hintNearby', { issue, left: left.slice(-22), right: right.slice(0, 22) })
}

// Only normalize unambiguous packaging mistakes on new files. Diffs and
// manually authored text always remain literal.
export function unwrapDocument(input: string) {
  const fenced = /^\s*\x60{3}(?:mcfunction|minecraft|text)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}\s*$/i.exec(input)
  const code = fenced && /^\s*\/?(?:pdraw\b|particle\s+(?:compose|emitter)\b)/m.test(fenced[1]) ? fenced[1] : input
  const commands = code.replace(/^([ \t]*)\/?(?:pdraw[ \t]+)?(?:particle[ \t]+)?(compose|emitter)(?=[ \t]+\S+[ \t]+at[ \t])/gm,
    '$1pdraw particle $2')
  // Handle a scalar circle radius and a trailing root lifetime only on
  // single-command compose lines. Never reinterpret expressions or comments.
  let depth = 0
  let lookDepth = 0
  let statement = false
  let block = false
  let comment = false
  return commands.split('\n').map(line => {
    if (!depth) block = /^\s*pdraw particle (?:compose|emitter)\s/.test(line)
    if (block) {
      // ParticleViewer recognizes # only between commands. Preserve generated
      // section labels as block comments without touching texture frame suffixes.
      if (depth && !comment && /^\s*#/.test(line))
        return line.replace(/^(\s*)#\s*(.*)$/, (_, space, note) => space + '/* ' + note.replaceAll('*/', '* /') + ' */')
      if (comment && !line.includes('*/')) return line
      const offset = comment ? line.indexOf('*/') + 2 : 0
      comment = false
      const body = line.slice(offset)
      // Work at statement boundaries inside look only. 'let size = 1;'
      // and size used as a binding or in an emitter frame are already valid.
      const tokens = /"(?:\\.|[^"\\])*"|\/\/.*|\/\*.*?(?:\*\/|$)|\blook\s*\{|[{};]|\bsize\s*=\s*\d*\.?\d+(?=\s*;)|[^\s{};"/]+|\S/g
      let cursor = 0
      let fixed = ''
      for (const match of body.matchAll(tokens)) {
        const token = match[0]
        if (token.startsWith('/*')) {
          comment = !token.endsWith('*/')
          continue
        }
        if (token.startsWith('//')) break
        if (token === '{' || /^look\s*\{$/.test(token)) {
          depth++
          if (token !== '{') lookDepth = depth
        } else if (token === '}') {
          if (depth === lookDepth) lookDepth = 0
          depth = Math.max(0, depth - 1)
        } else if (lookDepth && depth === lookDepth && statement && /^size\s*=/.test(token)) {
          fixed += body.slice(cursor, match.index) + token.replace(/^size\s*=\s*/, 'size ')
          cursor = match.index + token.length
        }
        statement = /^(?:[;{]|look\s*\{)$/.test(token)
      }
      if (cursor) line = line.slice(0, offset) + fixed + body.slice(cursor)
    }
    if (!/^\s*pdraw particle compose\s/.test(line) || line.includes('#') || line.includes('//')) return line
    const circle = line.replace(/\b(draw\s+circle\s+plane\s+\w+\s+radius\s+)(\d+(?:\.\d+)?)(?=\s+render\b)/g, '$1($2)')
    if (!/}\s*life\s+\d+;?\s*$/.test(circle) || circle.split('{').length !== circle.split('}').length) return circle
    return circle.replace(/}\s*(life\s+\d+);?(\s*)$/, '$1; }$2')
  }).join('\n')
}
