import { strFromU8, unzipSync } from "fflate"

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
  ["语法", "syntax", "dsl", "函数", "表达式", "公式"],
]
const stopWords = new Set([
  "the", "and", "for", "how", "with", "example", "examples",
  "怎么", "如何", "制作", "做", "设计", "实现", "效果", "特效", "粒子", "示例", "例子", "一个", "一种",
  "我", "要", "想", "可以", "的", "用", "写", "构建",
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

function searchTerms(query: string): { exact: RegExp; aliases: RegExp[] }[] {
  const words = query.match(/[a-z0-9]+(?:[._][a-z0-9]+)*|\p{Script=Han}+/gu) ?? []
  const terms = new Set<string>()
  for (const word of words) {
    const parts = /^\p{Script=Han}+$/u.test(word)
      ? word.split(chineseTerms).flatMap((part, index) => index % 2
        ? [part]
        : [...segmenter.segment(part)].map(({ segment }) => segment))
      : [word]
    for (const part of parts) {
      if (part && !stopWords.has(part)) terms.add(part)
    }
  }
  return [...terms].map((term) => ({
    exact: termPattern(term),
    aliases: [...new Set(synonyms.filter((group) => group.includes(term)).flat())]
      .filter((word) => word !== term).map(termPattern),
  }))
}

function matchScore(text: string, terms: ReturnType<typeof searchTerms>, phrases: string[]): number {
  const normalized = normalize(text)
  const phraseScore = phrases.some((phrase) => normalized.includes(phrase)) ? 5 : 0
  return terms.reduce((score, { exact, aliases }) => {
    if (exact.test(normalized)) return score + 3
    if (aliases.some((alias) => alias.test(normalized))) return score + 2
    return score
  }, phraseScore)
}

function contentLines(content: string): string[] {
  return content.replace(/\r?\n$/, "").split(/\r?\n/)
}

function excerpt(file: SkillFile, lines: string[], start: number, limit: number): string {
  if (!Number.isSafeInteger(start) || start < 1 || start > lines.length) {
    return `${file.path} 的起始行应为 1–${lines.length} 之间的整数。`
  }

  const nextPage = (line: number) => `\n\n继续读取 ${file.path}，start=${line}。`
  const header = `${file.path} · ${file.title} · 第 ${start}/${lines.length} 行\n`
  let page = ""
  for (let index = start - 1; index < lines.length; index++) {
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
  return header + page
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
  const terms = searchTerms(phrase)
  if (!terms.length) return directory(files, "")
  const phrases = terms.length > 1 ? [phrase, phrase.replace(/ +/g, "_")] : []
  const seeksSyntax = /语法|函数|表达式|公式|\b(?:syntax|dsl)\b/.test(phrase)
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
      const title = `${entry.title} ${entry.path}`
      const description = descriptions.get(entry.path) ?? ""
      const titleScore = matchScore(title, terms, phrases) * 4
      const categoryScore = matchScore(entry.category, terms, phrases) * 2
      const descriptionScore = matchScore(description, terms, phrases) * 2
      let bestLine = 0
      let bestScore = 0
      for (let line = 0; line < lines.length; line++) {
        let score = matchScore(lines[line], terms, phrases)
        if (score && lines[line].startsWith("#")) score *= example ? 2 : 3
        if (score > bestScore) {
          bestLine = line
          bestScore = score
        }
      }
      const score = titleScore + categoryScore + descriptionScore + bestScore
      const searchable = normalize([title, entry.category, description, entry.content].join("\n"))
      const coverage = terms.filter(({ exact, aliases }) => exact.test(searchable)
        || aliases.some((alias) => alias.test(searchable))).length
      const phraseBonus = phrases.some((phrase) => searchable.includes(phrase)) ? 12 : 0
      const syntaxBonus = seeksSyntax && entry.path === "references/syntax-and-dsl.md" ? 25 : 0
      const emitterBonus = seeksEmitter && example && /^pdraw particle emitter /m.test(entry.content) ? 6 : 0
      return {
        file: entry, lines, example, bestLine,
        score: score && score + coverage * 9 + phraseBonus + syntaxBonus + emitterBonus + (example ? 4 : 0),
      }
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score)

  const [best, ...rest] = results
  if (!best) {
    return `没找到「${path.slice(0, 120)}」。可换用具体效果名或 DSL 关键词，或查阅 examples/README.md、references/syntax-and-dsl.md。`
  }
  const related = rest.slice(0, 3)
    .map(({ file: entry }) => `- ${entry.path} · ${entry.title}`).join("\n")
  const footer = related ? `\n\n相关条目\n${related}` : ""
  const excerptStart = best.example ? 1 : Math.max(1, best.bestLine)
  if (best.example && footer) {
    const command = excerpt(best.file, best.lines, excerptStart, resultLimit)
    if (!command.includes("\n\n继续读取 ") && command.length + footer.length > resultLimit) return command
  }
  return excerpt(best.file, best.lines, excerptStart, resultLimit - footer.length) + footer
}
