import { exampleTitles } from './locales/examples.ts'
import { core } from './locales/core.ts'
import { chat } from './locales/chat.ts'
import { agent } from './locales/agent.ts'
import { skills } from './locales/skills.ts'
import { filmstripAnalysis } from './locales/filmstrip-analysis.ts'
import { production } from './locales/production.ts'
import { visualAudit } from './locales/visual-audit.ts'
import { preview } from './locales/preview.ts'

export const catalog = { ...core, ...chat, ...agent, ...skills, ...preview, ...visualAudit, ...production, ...filmstripAnalysis, ...exampleTitles } as const satisfies Record<string, readonly [string, string]>
export type MessageKey = keyof typeof catalog
export type Language = 'zh-CN' | 'en'
const preference = 'pa.language'
const listeners = new Set<() => void>()
export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'zh-CN'
}

function initialLanguage(): Language {
  if (typeof document === 'undefined') return 'zh-CN'
  try {
    const saved = localStorage.getItem(preference)
    if (isLanguage(saved)) return saved
  } catch { /* Browser storage can be disabled. */ }
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'zh-CN'
}

let current = initialLanguage()
export const language = () => current
export function setLanguage(next: Language, persist = true) {
  if (!isLanguage(next)) return
  if (persist) {
    try { localStorage.setItem(preference, next) } catch { /* Keep this session usable. */ }
  }
  if (next === current) return
  current = next
  for (const notify of listeners) notify()
}
export function subscribeLanguage(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export function t(key: MessageKey, args: Record<string, unknown> = {}, locale = current): string {
  const template = catalog[key][locale === 'en' ? 1 : 0]
  return template.replace(/\{(\w+)\}/g, (raw, name: string) =>
    Object.hasOwn(args, name) ? String(args[name]) : raw)
}
export function matchesLabel(raw: string, key: MessageKey): boolean {
  return catalog[key].some(label => label === raw)
}

// Existing workspaces contain rendered labels. Only use this for app-owned
// labels, never for the body of a chat message, source code or a model alias.
const labels = new Map<string, MessageKey>()
for (const key of Object.keys(catalog) as MessageKey[]) {
  for (const label of catalog[key]) {
    if (!/\{\w+\}/.test(label)) labels.set(label, key)
  }
}
// The stored history predates localization. Decode only app-owned formats
// with well-defined slots. User filenames, lookup terms and source stay literal.
const historyKeys: MessageKey[] = [
  'dialogs.imported', 'dialogs.restored', 'skills.load.failed', 'agent.readLocate', 'agent.readStart',
  'agent.filmstripDetail', 'agent.filmstripRendering', 'agent.writeSummary', 'agent.editSummary',
  'agent.particlePeak', 'agent.warningDetail', 'agent.passedDetail', 'preview.checkArgs',
  'validation.args', 'validation.overflow', 'validation.timeout', 'project.otherTab',
]
const historyPatterns = historyKeys.flatMap(key => catalog[key].map(template => {
  const names: string[] = []
  const source = template.split(/\{(\w+)\}/).map((part, index) => {
    if (index % 2 === 0) return part.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
    names.push(part)
    if (/^(count|line|checked|frames|images|start|end|max|status)$/.test(part)) return '([0-9.,]+)'
    return '(.*?)'
  }).join('')
  return { key, names, regex: new RegExp('^' + source + '$', 's') }
}))

function storedLabel(raw: string, depth: number): string {
  if (!raw || depth > 6) return raw
  const direct = labels.get(raw)
  if (direct) return t(direct)
  for (const { key, names, regex } of historyPatterns) {
    const match = raw.match(regex)
    if (!match) continue
    const args = Object.fromEntries(names.map((name, i) => {
      const value = match[i + 1]
      const nested = ['summary', 'peak', 'warning', 'call'].includes(name) || key === 'dialogs.restored'
      return [name, nested ? storedLabel(value, depth + 1) : value]
    }))
    return t(key, args)
  }
  return raw
}

export function translateLabel(raw: string): string {
  return storedLabel(raw, 0)
}

type ProjectName = { title:string; titleKind?:'project.new' | 'project.default' | 'custom' }
export function projectTitle(project: ProjectName): string {
  if (project.titleKind === 'custom') return project.title
  if (project.titleKind) return t(project.titleKind)
  // Legacy projects stored only the original Chinese names.
  if (project.title === '新对话' || project.title === 'New chat' || project.title === catalog['project.new'][0]) return t('project.new')
  if (project.title === catalog['project.default'][0]) return t('project.default')
  return project.title
}
