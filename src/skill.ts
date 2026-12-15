import { strFromU8, unzipSync } from "fflate"
import { exampleNotes, exampleTitles } from "./locales/examples.ts"
import { language, t } from "./i18n.ts"
import type { skills } from "./locales/skills.ts"
import { searchFormulaHelp } from "./formula-help.ts"
import { composeRules, composeSyntax } from "./design.ts"

export interface SkillFile {
  path: string
  title: string
  content: string
  category: string
  preview?: string
}

export const skillVersion = "5.3"
export const skillArchive = () => new URL("../assets/Design-Particle-VFX-v5.3.zip", import.meta.url)
const root = "Design-Particle-VFX/"
const resultLimit = 2000
const exampleCategories = [
  "composition", "emitters", "exit", "formation", "geometry",
  "materials", "motion", "sampling", "showcases",
] as const

type CategoryKey = Extract<keyof typeof skills, `skills.category.${string}`>

const sourceLabels = new WeakMap<SkillFile, { title: string; category: string }>()

function sourceTitle(path: string, content: string): string {
  if (path === "examples/showcases/pdraw-prism-logo-3d.mcfunction") return t("skills.title.prism", {}, "zh-CN")
  const heading = content.split(/\r?\n/).find((line) => /^#+\s.*\p{Script=Han}/u.test(line))
  if (!heading) return path.slice(path.lastIndexOf("/") + 1)
  const title = heading.replace(/^#+\s*/, "")
  const quotedTitle = title.match(/^《([^》]+)》/)
  if (quotedTitle) return quotedTitle[1]
  return title.split(/[（(]| · /)[0].trim()
}

const titleKeys = {
  "SKILL.md": "skills.title.guide",
  "examples/README.md": "skills.title.examples",
  "examples/showcases/pdraw-prism-logo-3d.mcfunction": "skills.title.prism",
  "references/aesthetic-and-micro-sculpting.md": "skills.title.aesthetics",
  "references/kinetic-and-exit-guide.md": "skills.title.kinetics",
  "references/production.md": "skills.title.production",
  "references/preview-and-verify.md": "skills.title.preview",
  "references/syntax-and-dsl.md": "skills.title.syntax",
  "references/vfx-recipes.md": "skills.title.recipes",
  "references/visual-tuning.md": "skills.title.tuning",
} as const

function translatedTitle(path: string): string {
  const key = titleKeys[path as keyof typeof titleKeys]
  if (key) return t(key)
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.mcfunction$/, "")
  const id = ("example." + name) as keyof typeof exampleTitles
  return Object.hasOwn(exampleTitles, id) ? t(id) : name
}

function getCategory(path: string, exampleFolder?: string): CategoryKey | undefined {
  const folder = exampleCategories.find((entry) => entry === exampleFolder)
  if (folder) return `skills.category.${folder}`
  if (path === "SKILL.md") return "skills.category.guide"
  if (path === "examples/README.md") return "skills.category.examples"
  if (/^references\/[^/]+\.md$/.test(path)) return "skills.category.references"
}

function jpegDataUrl(data: Uint8Array): string {
  let bytes = ""
  for (let offset = 0; offset < data.length; offset += 8192) {
    bytes += String.fromCharCode(...data.subarray(offset, offset + 8192))
  }
  return `data:image/jpeg;base64,${btoa(bytes)}`
}

function translatedSource(path: string, original: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.mcfunction$/, "")
  const notes = exampleNotes[name]
  if (!notes) return original
  let i = 0
  // Only translate full-line comments. Never rewrite commands, glyphs or arguments.
  return original.replace(/^# [^\r\n]*\p{Script=Han}[^\r\n]*/gmu, line => {
    const note = notes[i++]
    return note ? "# " + note : line
  })
}

export function parseSkill(data: Uint8Array, guides: Record<string, string> = {}): SkillFile[] {
  const entries = unzipSync(data)
  const files: SkillFile[] = []
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith(root)) continue
    const path = name.slice(root.length)
    const example = path.match(/^examples\/([^/]+)\/([^/]+)\.mcfunction$/)
    const category = getCategory(path, example?.[1])
    if (!category) continue

    const content = strFromU8(bytes)
    const title = sourceTitle(path, content)
    const english = example ? translatedSource(path, content) : guides[path]
    const file: SkillFile = {
      path,
      get content() { return language() === "en" && english ? english : content },
      get category() { return t(category) },
      get title() { return language() === "en" ? translatedTitle(path) : title },
    }
    if (example) {
      const preview = entries[`${root}examples/${example[1]}/previews/${example[2]}.jpg`]
      if (preview) file.preview = jpegDataUrl(preview)
    }
    sourceLabels.set(file, { title, category: t(category, {}, "zh-CN") })
    files.push(file)
  }
  return files
}

let skill: Promise<SkillFile[]> | undefined

export function loadSkill(): Promise<SkillFile[]> {
  skill ??= fetch(skillArchive())
    .then(async (response) => {
      if (!response.ok) throw new Error(t("skills.load.failed", { status: response.status }))
      const [buffer, guides] = await Promise.all([
        response.arrayBuffer(),
        import.meta.env ? import("./guide-text.ts").then(m => m.guides) : undefined,
      ])
      const files = parseSkill(new Uint8Array(buffer), guides)
      if (!files.length) throw new Error(t("skills.load.empty"))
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
  ["自适应", "adaptive"],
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
    return t("skills.range", { path: file.path, total: lines.length })
  }

  const nextPage = (line: number) => t("skills.nextPage", { path: file.path, line })
  const header = t("skills.pageHeader", { path: file.path, title: file.title, start, total: lines.length })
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
  if (!entries.size) return t("skills.missingPath", { path: path.slice(0, 120) })
  return [...entries].map(([name, title]) => `${name} · ${title}`).join("\n").slice(0, resultLimit)
}

function singlePointHelp(phrase: string): string | undefined {
  if (/单个点|单一?点|一个点|\b(?:single|one)\s+(?:dynamic\s+)?(?:point|particle)\b|\bdraw\s+point\b/.test(phrase)) {
    return t("skills.pointHelp", { command: "`draw curve vec3(cos(time.s), 0, sin(time.s)) render points samples 1`" })
  }
}

// Keep complete files and example commands intact. For broad manual searches
// return the highest scoring lines, with their original location for follow-up.
export function lookupToolHint(files: SkillFile[], query: string, start?: number) {
  if (start || /\.(md|mcfunction)$/i.test(query.trim())) return lookupSkill(files, query, start)
  const topics = normalize(query.slice(0, 256))
  if (/相机|机位|取景|镜头|\b(?:camera|framing)\b/.test(topics)) return t('production.camera')
  if (/\b(?:look|compose)\b/.test(topics) && /\bpos\b/.test(topics) && !/\bemitter\b/.test(topics)) return t('production.hintPos')
  if (!/示例|例子|发射器|\b(?:examples?|emitters?)\b/.test(topics)) {
    const adaptive = /\b(?:max_gap|adaptive sampling)\b|自适应采样/.test(topics)
    const budget = /上限|预算|限制|\b(?:limits?|cap|budget)\b/.test(topics)
    if (budget && (adaptive || /\b(?:compose|grid)\b|网格|采样/.test(topics))) return t("skills.hint.budget")
    if (adaptive) return t("skills.hint.adaptive")
  }
  const notes: string[] = []
  const advanced = /\b(emitters?|trails?|grids?|transforms?|where|offsets?|cameras?|textures?|filters?|groups?|templates?)\b|发射器|相机|贴图|网格|变换|拖尾/.test(topics)
  if (!advanced && /\b(draw (circle|curve)|compose|render (points|ribbon)|look|pdraw)\b/.test(topics)
      && /语法|写法|用法|样例|完整示例|分号|括号|\b(syntax|usage|life|loop|semicolons?|parentheses)\b/.test(topics)) {
    notes.push(composeSyntax, composeRules())
    if (/circle|圆/.test(topics)) notes.push(t("skills.hint.circle"))
  }
  if (!advanced && /\b(look|render|ribbon)\b/.test(topics) && /\b(size|scale|alpha|colou?r|sample\.u|width|opacity)\b|宽度|透明度/.test(topics)) {
    notes.push(t("skills.hint.look"))
  }
  if (!advanced && /\brepeat\b/.test(topics)) {
    notes.push(t("skills.hint.repeat"))
  }
  if (!advanced && /\b(noise|floor|sqrt|abs|sin|cos|tau)\b/.test(topics) && /函数|数学|列表|支持|可用|math|function/.test(topics)) {
    notes.push(t("skills.hint.math"))
  }
  if (/\b(loop|cycles?|duration|time\.s|ticks?|lifespan|lifetime|time (?:variable|progress)|normalized progress)\b|循环|时长|寿命|时间变量|时间进度|内置进度/.test(topics)) {
    notes.push(t("skills.hint.time"))
  }
  if (/\b(helix|helices|spiral)\b|螺旋|螺线/.test(topics)) {
    notes.push(t("skills.hint.helix"))
  }
  if (/\bsphere\b|球形|球面/.test(topics)) {
    notes.push(t("skills.hint.sphere"))
  }
  if (notes.length && !advanced && (!/示例|examples?\b/.test(topics) || /语法|写法|\b(?:syntax|usage)\b/.test(topics))) {
    const formula = searchFormulaHelp(topics)
    return [...notes, ...(formula ? [formula] : [])].join("\n")
  }
  const result = lookupSkill(files, query, start)
  const match = result.match(/^(references\/[^ ]+\.md) · [^\n]* · [^\d\n]*(\d+)\//)
  if (!match || result.length < 650) return result
  const terms = searchTerms(queryWords(topics).filter(t => !stopWords.has(t)))
  const nextPage = t("skills.nextPage", { path: match[1], line: "{line}" }).split("{line}")[0]
  const related = t("skills.related", { entries: "" })
  const lines = result.split(related)[0].split(nextPage)[0].split("\n").slice(1)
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
  const normalized = path.toLowerCase()
  const exact = files.find(entry => entry.path.toLowerCase() === normalized)
  // A model often follows a document link by basename, or paginates a
  // previous keyword search. Resolve only unambiguous paths.
  const byName = exact || normalized.includes('/') ? [] : files.filter(entry => {
    const name = entry.path.toLowerCase().split('/').at(-1)!
    return name === normalized || name.replace(/\.(md|mcfunction)$/, '') === normalized
  })
  const file = exact ?? (byName.length === 1 ? byName[0] : undefined)
  if (!file && start !== undefined && normalized && !normalized.includes('/') && !/\.(?:md|mcfunction)$/.test(normalized)) {
    const best = lookupSkill(files, path).split(' · ')[0]
    const target = files.find(entry => entry.path === best)
    if (target) return excerpt(target, contentLines(target.content), start, resultLimit)
  }
  if (file) return excerpt(file, contentLines(file.content), start ?? 1, resultLimit)
  if (start !== undefined || /\.(?:md|mcfunction)$/i.test(path)) {
    return t("skills.missingPath", { path: path.slice(0, 120) })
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
      const labels = sourceLabels.get(entry) ?? entry
      const title = normalize(`${labels.title} ${entry.title} ${entry.path}`)
      const category = normalize(`${labels.category} ${entry.category}`)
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
      if (help) return t("skills.missingExample", { help })
    }
    return t("skills.noMatch", { query: path.slice(0, 120) })
  }
  const related = rest.filter(({ score }) => score >= best.score / 2).slice(0, 2)
    .map(({ file: entry }) => `- ${entry.path} · ${entry.title}`).join("\n")
  const footer = related ? t("skills.related", { entries: related }) : ""
  if (best.example && footer) {
    const command = excerpt(best.file, best.lines, 1, resultLimit)
    const nextPage = t("skills.nextPage", { path: best.file.path, line: "{line}" }).split("{line}")[0]
    if (!command.includes(nextPage) && command.length + footer.length > resultLimit) return command
  }
  const context = terms.length > 1 ? 4 : 2
  const [startLine, endLine] = best.example ? [1, best.lines.length] : referenceExcerpt(best.lines, best.bestLine, context)
  return excerpt(best.file, best.lines, startLine, resultLimit - footer.length, endLine) + footer
}
