import { strFromU8, unzipSync } from "fflate"
import { searchFormulaHelp } from "./formula-help.ts"
import { composeRules, composeSyntax } from "./design.ts"

export interface SkillFile {
  path: string
  title: string
  content: string
  category: string
  preview?: string
}

const root = "Design-Particle-VFX/"
const resultLimit = 2000
const categoryNames = new Map([
  ["composition", "组合"],
  ["emitters", "发射器"],
  ["exit", "退场"],
  ["formation", "入场"],
  ["geometry", "几何"],
  ["materials", "材质"],
  ["motion", "运动"],
  ["sampling", "采样"],
  ["showcases", "完整演出"],
])

function getTitle(path: string, content: string): string {
  if (path === "examples/showcases/pdraw-prism-logo-3d.mcfunction") {
    return "ParticleDrawing 官方 3D 棱镜标志"
  }
  const heading = content.split(/\r?\n/).find((line) => /^#+\s.*\p{Script=Han}/u.test(line))
  if (!heading) return path.slice(path.lastIndexOf("/") + 1)
  const title = heading.replace(/^#+\s*/, "")
  const quotedTitle = title.match(/^《([^》]+)》/)
  if (quotedTitle) return quotedTitle[1]
  return title.split(/[（(]| · /)[0].trim()
}

function getCategory(path: string, exampleFolder?: string): string | undefined {
  if (exampleFolder) return categoryNames.get(exampleFolder)
  if (path === "SKILL.md") return "设计指南"
  if (path === "examples/README.md") return "示例目录"
  if (/^references\/[^/]+\.md$/.test(path)) return "参考资料"
}

function jpegDataUrl(data: Uint8Array): string {
  let bytes = ""
  for (let offset = 0; offset < data.length; offset += 8192) {
    bytes += String.fromCharCode(...data.subarray(offset, offset + 8192))
  }
  return `data:image/jpeg;base64,${btoa(bytes)}`
}

export function parseSkill(data: Uint8Array): SkillFile[] {
  const entries = unzipSync(data)
  const files: SkillFile[] = []
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith(root)) continue
    const path = name.slice(root.length)
    const example = path.match(/^examples\/([^/]+)\/([^/]+)\.mcfunction$/)
    const category = getCategory(path, example?.[1])
    if (!category) continue

    const content = strFromU8(bytes)
    const file: SkillFile = { path, content, category, title: getTitle(path, content) }
    if (example) {
      const preview = entries[`${root}examples/${example[1]}/previews/${example[2]}.jpg`]
      if (preview) file.preview = jpegDataUrl(preview)
    }
    files.push(file)
  }
  return files
}

let skill: Promise<SkillFile[]> | undefined

export function loadSkill(): Promise<SkillFile[]> {
  skill ??= fetch(new URL("../assets/Design-Particle-VFX-v5.1.zip", import.meta.url))
    .then(async (response) => {
      if (!response.ok) throw new Error(`技能包加载失败（HTTP ${response.status}）`)
      const files = parseSkill(new Uint8Array(await response.arrayBuffer()))
      if (!files.length) throw new Error("技能包中没有可读资料。")
      return files
    })
    .catch((error: unknown) => {
      skill = undefined
      throw error
    })
  return skill
}

const synonyms = [
  ["光环", "光圈", "晕环", "柔晕", "光晕", "halo", "环带", "圆环", "转环", "ring", "rings"],
  ["环形", "闭环", "环绕", "圆环", "转环", "ring", "rings", "orbit", "circle"],
  ["旋转", "反旋", "转动", "转环", "rotate", "rotating", "rotation"],
  ["发射器", "发射源", "emitter", "emitters"],
  ["喷泉", "fountain"],
  ["拖尾", "尾迹", "trail"],
  ["入场", "成形", "formation"],
  ["退场", "离场", "exit"],
  ["泛光", "bloom", "emission"],
  ["时间", "时钟", "time", "clock"],
  ["采样", "sample", "samples", "sampling"],
  ["颜色", "色彩", "color", "colour", "rgb"],
  ["插值", "混合", "mix", "lerp", "interpolation"],
  ["形状", "样式", "shape", "style"],
  ["立方体", "方块粒子", "cube"],
  ["寿命", "lifetime", "life"],
]
const syntaxTerms = [
  "syntax", "dsl", "function", "functions", "signature", "parameter", "parameters", "argument", "arguments",
  "variable", "variables", "语法", "函数", "表达式", "公式", "用法", "参数", "签名", "变量",
]
const exampleTerms = ["example", "examples", "示例", "例子"]
const stopWords = new Set([
  "the", "and", "for", "how", "with", "what", "is", "to", "vs", "use", "particle", "pdraw",
  "怎么", "如何", "制作", "做", "设计", "实现", "效果", "特效", "粒子", "一个", "一种",
  "我", "要", "想", "可以", "的", "和", "与", "用", "写", "构建",
  ...syntaxTerms, ...exampleTerms,
])
const segmenter = new Intl.Segmenter("zh", { granularity: "word" })
const chineseTerms = new RegExp(`(${[...new Set(synonyms.flat().concat([...stopWords]))]
  .filter((word) => /^\p{Script=Han}{2,}$/u.test(word))
  .sort((a, b) => b.length - a.length).join("|")})`, "g")

function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[-–—]/g, " ")
}

function termPattern(term: string): RegExp {
  if (/^\p{Script=Han}+$/u.test(term)) return new RegExp(term)
  return new RegExp(`(?<![a-z0-9])${term.replace(/\./g, "\\.")}(?![a-z0-9])`)
}

function queryWords(query: string): string[] {
  const words = query.match(/[a-z0-9]+(?:[._][a-z0-9]+)*|\p{Script=Han}+/gu) ?? []
  const terms = new Set<string>()
  for (const word of words) {
    const parts = /^\p{Script=Han}+$/u.test(word)
      ? word.split(chineseTerms).flatMap((part, index) => index % 2
        ? [part]
        : [...segmenter.segment(part)].map(({ segment }) => segment))
      : [word]
    for (const part of parts) {
      if (part) terms.add(part)
    }
  }
  return [...terms]
}

function searchTerms(words: string[]): { exact: RegExp; aliases: RegExp[] }[] {
  return words.map((term) => ({
    exact: termPattern(term),
    aliases: [...new Set(synonyms.filter((group) => group.includes(term)).flat())]
      .filter((word) => word !== term).map(termPattern),
  }))
}

function matchScore(normalized: string, terms: ReturnType<typeof searchTerms>, phrases: RegExp[]): number {
  const phraseScore = phrases.some((phrase) => phrase.test(normalized)) ? 5 : 0
  return terms.reduce((score, { exact, aliases }) => {
    if (exact.test(normalized)) return score + 3
    if (aliases.some((alias) => alias.test(normalized))) return score + 2
    return score
  }, phraseScore)
}

function contentLines(content: string): string[] {
  return content.replace(/\r?\n$/, "").split(/\r?\n/)
}

function excerpt(file: SkillFile, lines: string[], start: number, limit: number, end = lines.length): string {
  if (!Number.isSafeInteger(start) || start < 1 || start > lines.length) {
    return `${file.path} 的起始行应为 1–${lines.length} 之间的整数。`
  }

  const nextPage = (line: number) => `\n\n继续读取 ${file.path}，start=${line}。`
  const header = `${file.path} · ${file.title} · 第 ${start}/${lines.length} 行\n`
  let page = ""
  for (let index = start - 1; index < end; index++) {
    const line = lines[index]
    const footer = index + 1 < lines.length ? nextPage(index + 2) : ""
    const prefix = index === start - 1 ? "" : "\n"
    if (header.length + page.length + prefix.length + line.length + footer.length > limit) {
      if (index === start - 1) {
        return header + line.slice(0, limit - header.length - footer.length - 1) + "…" + footer
      }
      return header + page + nextPage(index + 1)
    }
    page += prefix + line
  }
  return header + page + (end < lines.length ? nextPage(end + 1) : "")
}

function referenceExcerpt(lines: string[], bestLine: number, context: number): [start: number, end: number] {
  const headings = lines.map((line) => line.match(/^(#{1,6}) /)?.[1].length ?? 0)
  const heading = headings.lastIndexOf(2, bestLine)
  const subsection = headings.lastIndexOf(3, bestLine)
  const sectionStart = Math.max(0, heading, subsection)
  const sectionDepth = headings[sectionStart] || 2
  const sectionEnd = headings.findIndex((depth, index) => index > bestLine && depth > 0 && depth <= sectionDepth)
  let start = Math.max(sectionStart, bestLine - context)
  // Keep a matching line inside a fenced example with its opening fence.
  const fences = lines.slice(sectionStart, bestLine).flatMap((line, index) => /^\s*```/.test(line) ? [sectionStart + index] : [])
  if (fences.length % 2) start = Math.min(start, fences[fences.length - 1])
  return [start + 1, sectionEnd === -1 ? lines.length : sectionEnd]
}

function directory(files: SkillFile[], path: string): string {
  const entries = new Map<string, string>()
  for (const file of files) {
    if (!file.path.startsWith(path)) continue
    const name = file.path.slice(path.length)
    const slash = name.indexOf("/")
    if (slash === -1) entries.set(file.path, file.title)
    else entries.set(path + name.slice(0, slash + 1), file.category)
  }
  if (!entries.size) return `找不到「${path.slice(0, 120)}」。可查阅 examples/README.md 或搜索关键词。`
  return [...entries].map(([name, title]) => `${name} · ${title}`).join("\n").slice(0, resultLimit)
}

function singlePointHelp(phrase: string): string | undefined {
  if (/单个点|单一?点|一个点|\b(?:single|one)\s+(?:dynamic\s+)?point\b|\bdraw\s+point\b/.test(phrase)) {
    return "在 compose 内动态定位单个粒子\n"
      + "`draw curve vec3(cos(time.s), 0, sin(time.s)) render points samples 1`\n"
      + "`vec3(x, y, z)` 给出局部坐标，三个分量都可以用公式。已有命名点集用 `draw pointset` 引用。\n"
      + "完整示例：examples/motion/staggered-lift.mcfunction"
  }
}

// Keep complete files and example commands intact. For broad manual searches
// return the highest scoring lines, with their original location for follow-up.
export function lookupToolHint(files: SkillFile[], query: string, start?: number) {
  if (start || /\.(md|mcfunction)$/i.test(query.trim())) return lookupSkill(files, query, start)
  const topics = normalize(query.slice(0, 256))
  const notes: string[] = []
  const advanced = /\b(emitter|trail|grid|transform|where|offset|camera|texture|filter|group|template)\b|发射器|相机|贴图|网格|变换|拖尾/.test(topics)
  if (!advanced && /\b(draw (circle|curve)|compose|render (points|ribbon)|look|pdraw)\b/.test(topics)
      && /语法|写法|用法|样例|完整示例|分号|括号|\b(syntax|usage|life|loop)\b/.test(topics)) {
    notes.push(composeSyntax, composeRules)
    if (/circle|圆/.test(topics)) notes.push("圆形可将 draw curve vec3(…) 换成 draw circle plane xz radius (2)，半径须带括号。")
  }
  if (!advanced && /\b(look|render|ribbon)\b/.test(topics) && /\b(size|scale|alpha|color|sample\.u)\b|宽度|透明度/.test(topics)) {
    notes.push("compose 用 let 定义随 sample.u（沿线 0..1）、sample.index、time.s（秒）变化的量，let 在 draw 前。示例 look { color = rgb(0.2,0.6,1); size 0.12; scale = 0.2+sin(PI*sample.u); alpha = 1-smoothstep(4,4.75,time.s); glow additive; }。size 必须为静态正数，用 scale 调宽。")
  }
  if (!advanced && /\brepeat\b/.test(topics)) {
    notes.push("repeat N as part { let a = TAU * part.index / N; … }，N 换为整数，part.index 从 0 起，life 在 repeat 外。")
  }
  if (!advanced && /\b(noise|floor|sqrt|abs|sin|cos|tau)\b/.test(topics) && /函数|数学|列表|支持|可用|math|function/.test(topics)) {
    notes.push("公式可用 PI、TAU、sin(x)、cos(x)、asin(x)、abs(x)、sqrt(x)、floor(x)、min(a,b)、max(a,b)、noise(x,y,z[,seed])。角度用弧度。")
  }
  if (/\b(loop|cycles?|duration|time\.s|ticks?|lifespan)\b|循环|时长|寿命|时间变量|时间进度|内置进度/.test(topics)) {
    notes.push("compose 没有内置 T，time.s 为秒，life 用刻（20 刻/秒）。周期 T 秒用 fract(time.s / T) 得到 0..1 进度，life 写 20*T 算出的整数。循环首尾的位置与颜色需衔接。")
  }
  if (/\b(helix|helices|spiral)\b|螺旋|螺线/.test(topics)) {
    notes.push("螺旋可用 let a = TAU * 3 * sample.u + time.s; draw curve vec3(cos(a), 4 * sample.u, sin(a)) render ribbon samples 128。多股用 repeat 和不同相位。示例 examples/geometry/paired-helices.mcfunction")
  }
  if (/\bsphere\b|球形|球面/.test(topics)) {
    notes.push("公式球面可用 draw curve spherical(r, sample.index * 2.399963, asin(2 * sample.u - 1)) render points samples 512。r 为半径，可随 time.s 变化。")
  }
  if (notes.length && !advanced && (!/示例|examples?\b/.test(topics) || /语法|写法/.test(topics))) {
    const formula = searchFormulaHelp(topics)
    return [...notes, ...(formula ? [formula] : [])].join("\n")
  }
  const result = lookupSkill(files, query, start)
  const match = result.match(/^(references\/[^ ]+\.md) .*?第 (\d+)\//)
  if (!match || result.length < 650) return result
  const terms = searchTerms(queryWords(topics).filter(t => !stopWords.has(t)))
  const lines = result.split(/\n\n(?:继续读取|相关条目)/)[0].split("\n").slice(1)
  const best = lines.map((text, index) => ({
    text: text.trim(), index, score: matchScore(normalize(text), terms, []),
  })).filter(item => item.score && !item.text.startsWith("#"))
    .sort((a, b) => b.score - a.score).slice(0, 5)
  if (!best.length) return result
  let left = 600
  const selected = best.filter(({text}) => {
    if (text.length > left) return false
    left -= text.length
    return true
  }).sort((a, b) => a.index - b.index)
  if (!selected.length) return result
  return [match[1], ...selected.map(({index, text}) => (Number(match[2]) + index) + " " + text)].join("\n")
}

export function lookupSkill(files: SkillFile[], query: string, start?: number): string {
  const path = query.trim().slice(0, 256).replace(/^[`"']|[`"']$/g, "").replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "").replace(/^Design-Particle-VFX\//i, "")
  const file = files.find((entry) => entry.path.toLowerCase() === path.toLowerCase())
  if (file) return excerpt(file, contentLines(file.content), start ?? 1, resultLimit)
  if (start !== undefined || /\.(?:md|mcfunction)$/i.test(path)) {
    return `找不到「${path.slice(0, 120)}」。可查阅 examples/README.md 或搜索关键词。`
  }

  const folder = path.endsWith("/") ? path : `${path}/`
  if (!path || path.endsWith("/") || files.some((entry) => entry.path.startsWith(folder))) {
    return directory(files, path ? folder : "")
  }

  const phrase = normalize(path)
  const words = queryWords(phrase)
  const seeksSyntax = syntaxTerms.some((term) => words.includes(term)) || /[a-z0-9_.]+\(/.test(phrase)
  const seeksExample = exampleTerms.some((term) => words.includes(term))
  const point = singlePointHelp(phrase)
  if (point) {
    if (seeksExample) {
      const example = files.find((entry) => entry.path === "examples/motion/staggered-lift.mcfunction")
      if (example) return excerpt(example, contentLines(example.content), 1, resultLimit)
    }
    return point
  }
  const syntaxReference = files.find((entry) => entry.path === "references/syntax-and-dsl.md")
  const topics = words.filter((word) => !stopWords.has(word))
  const formula = seeksExample ? undefined : searchFormulaHelp(phrase)
  if (formula) return formula
  const terms = searchTerms(topics)
  if (!terms.length) {
    if (seeksSyntax && syntaxReference) return excerpt(syntaxReference, contentLines(syntaxReference.content), 1, resultLimit)
    if (seeksExample) return lookupSkill(files, "examples/README.md")
    return directory(files, "")
  }
  const phrases = topics.length > 1 && /^[a-z0-9_ ]+$/.test(topics.join(" "))
    ? [termPattern(topics.join(" ")), termPattern(topics.join("_"))] : []
  const seeksEmitter = /发射器|\bemitters?\b/.test(phrase)
  const descriptions = new Map<string, string>()
  const index = files.find((entry) => entry.path === "examples/README.md")
  for (const match of index?.content.matchAll(/^\| \[[^\]]+\]\(([^)]+\.mcfunction)\) \| ([^\n]*?) \|/gm) ?? []) {
    descriptions.set(`examples/${match[1]}`, match[2])
  }

  const results = files
    .filter((entry) => entry !== index)
    .map((entry) => {
      const lines = contentLines(entry.content)
      const example = entry.path.endsWith(".mcfunction")
      const title = normalize(`${entry.title} ${entry.path}`)
      const category = normalize(entry.category)
      const description = normalize(descriptions.get(entry.path) ?? "")
      const titleScore = matchScore(title, terms, phrases) * 4
      const categoryScore = matchScore(category, terms, phrases) * 2
      const descriptionScore = matchScore(description, terms, phrases) * 2
      const normalizedLines = lines.map(normalize)
      const searchable = [title, category, description, normalizedLines.join("\n")].join("\n")
      const coverage = terms.filter(({ exact, aliases }) => exact.test(searchable)
        || aliases.some((alias) => alias.test(searchable))).length
      let bestLine = 0
      let bestScore = 0
      let inlineScore = 0
      const context = terms.length > 1 ? 4 : 2
      const headings = entry === syntaxReference ? normalizedLines.map((line) => /^#{2,6} /.test(line)) : []
      let sectionStart = 0
      let parentHeading = ""
      for (let line = 0; coverage && line < lines.length; line++) {
        if (headings[line]) sectionStart = line
        const normalized = normalizedLines[line]
        if (normalized.startsWith("## ")) parentHeading = normalized
        let score = matchScore(normalized, terms, phrases)
        if (!score) continue
        if (lines[line].startsWith("#")) score *= example ? 2 : 3
        if (entry === syntaxReference) {
          const code = [...normalized.matchAll(/`([^`]+)`/g)].map((match) => match[1])
          const inline = matchScore(code.join(" "), terms, phrases)
          const firstCode = code[0]?.split(/\s\/\s|\|/)[0] ?? ""
          const declaration = matchScore(firstCode, terms, phrases)
          const signature = firstCode.match(/^[a-z_]+(?= <)/)?.[0]
          inlineScore = Math.max(inlineScore, inline)
          score += inline + declaration * (firstCode.includes("<") ? 3 : 2)
          if (signature) score += matchScore(signature, terms, []) * 3
          if (context > 2) {
            const window = normalizedLines.slice(Math.max(sectionStart, line - context), line + context + 1)
            const nextSection = window.findIndex((value, index) => index > 0 && /^#{2,6} /.test(value))
            const surroundingText = [parentHeading, ...window.slice(0, nextSection === -1 ? undefined : nextSection)].join("\n")
            const matches = terms.filter(({ exact, aliases }) => exact.test(surroundingText)
              || aliases.some((alias) => alias.test(surroundingText))).length
            score += matches * 12
          }
        }
        if (score > bestScore) {
          bestLine = line
          bestScore = score
        }
      }
      const score = titleScore + categoryScore + descriptionScore + bestScore
      const phraseBonus = phrases.some((phrase) => phrase.test(searchable)) ? 12 : 0
      const syntaxBonus = entry === syntaxReference && !seeksExample ? (seeksSyntax ? 35 : 0) + inlineScore * 5 : 0
      const exampleBonus = example ? seeksExample ? 30 : 4 : 0
      const emitterBonus = seeksEmitter && example && /^pdraw particle emitter /m.test(entry.content) ? 6 : 0
      return {
        file: entry, lines, example, bestLine,
        score: score && score + coverage * 9 + phraseBonus + syntaxBonus + emitterBonus + exampleBonus,
      }
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)

  const [best, ...rest] = results
  if (!best) {
    if (seeksExample) {
      const help = searchFormulaHelp(phrase)
      if (help) return `技能包内没有匹配的示例。\n\n${help}`
    }
    return `没找到「${path.slice(0, 120)}」。可换用具体效果名或 DSL 关键词，或查阅 examples/README.md、references/syntax-and-dsl.md。`
  }
  const related = rest.filter(({ score }) => score >= best.score / 2).slice(0, 2)
    .map(({ file: entry }) => `- ${entry.path} · ${entry.title}`).join("\n")
  const footer = related ? `\n\n相关条目\n${related}` : ""
  if (best.example && footer) {
    const command = excerpt(best.file, best.lines, 1, resultLimit)
    if (!command.includes("\n\n继续读取 ") && command.length + footer.length > resultLimit) return command
  }
  const context = terms.length > 1 ? 4 : 2
  const [startLine, endLine] = best.example ? [1, best.lines.length] : referenceExcerpt(best.lines, best.bestLine, context)
  return excerpt(best.file, best.lines, startLine, resultLimit - footer.length, endLine) + footer
}
