// Hints supplement an actual Viewer diagnostic. They never replace parsing or
// authorize editing beyond the document ranges returned by read.
export function explainIssue(source: string, issue: string) {
  const at = issue.match(/第\s*(\d+)\s*行[，, ]+第\s*(\d+)\s*列/)
  if (!at) return issue
  const line = source.split('\n')[Number(at[1]) - 1]
  if (!line) return issue
  const column = Number(at[2]) - 1
  const left = line.slice(Math.max(0, column - 60), column)
  const right = line.slice(column, column + 60)
  const hint = (text: string) => issue + '。' + text
  if (issue.includes('“#”')) return hint('移除所有行尾 # 注释，注释放到独立行。')
  if (/需要 at/.test(issue) && /\bparticle compose\b/.test(left))
    return hint('compose 与 at 之间只能放一个名称，如 pdraw particle compose my_fx at ~ ~2 ~ { … }。')
  if (/radius\s*$/.test(left) && !right.startsWith('('))
    return hint('radius 参数必须有括号，如 radius (2)。')
  if (/^\s*life\b/.test(right) && source.includes('particle compose') && issue.includes('多余'))
    return hint('life 需要在最后一个右花括号之前，如 … } } life 100; }。')
  if (/^\s*life\b/.test(right) && source.includes('particle compose'))
    return hint('每条 compose 仅在最外层末尾写一次 life 刻数。移除 repeat、draw 和 look 内所有 life。')
  if (/\bdraw\s*$/.test(left) && /^\s*points?\b/.test(right))
    return hint('散点用 draw curve vec3(x,y,z) render points samples N，单点 N=1。')
  if (/\bsize\s*$/.test(left))
    return hint('compose 的 size 后直接接静态正数，动态尺寸用 scale = 表达式。')
  if (/^\s*(style|glow|texture)\b/.test(right) && /render/.test(left))
    return hint('外观写进 look，例如 render points samples 64 { look { style soft_dot; glow additive; } }。')
  if (/需要 look/.test(issue))
    return hint('draw 尾块只能放 look { … }，把 let 移到 draw 前面。')
  if (/\bif\b/.test(left + right))
    return hint('条件表达式用 条件 ? 值1 : 值2。')
  return issue + '（附近 ' + left.slice(-22) + '▸' + right.slice(0, 22) + '）'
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
  return commands.split('\n').map(line => {
    if (!/^\s*pdraw particle compose\s/.test(line) || line.includes('#') || line.includes('//')) return line
    const circle = line.replace(/\b(draw\s+circle\s+plane\s+\w+\s+radius\s+)(\d+(?:\.\d+)?)(?=\s+render\b)/g, '$1($2)')
    if (!/}\s*life\s+\d+;?\s*$/.test(circle) || circle.split('{').length !== circle.split('}').length) return circle
    return circle.replace(/}\s*(life\s+\d+);?(\s*)$/, '$1; }$2')
  }).join('\n')
}
