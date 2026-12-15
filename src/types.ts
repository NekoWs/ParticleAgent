import { t } from './i18n.ts'
import { K } from './tokens.ts'
import type { Usage, Connection, Model } from './api.ts'

export type Version = { id: string; source: string; title: string; time: number }
export type Entry = {
  id: string
  role: 'user' | 'assistant' | 'action' | 'warning' | 'error' | 'notice'
  text: string
  reasoning?: string
  images?: string[]
  detail?: string
  version?: string
  model?: string
}
export type RecordUsage = Usage & { model: string; at: number; partial?: boolean }
// Ignore calls without explicit usage details. Old positive cache counts
// were reported by the provider, but historical zero could mean missing.
export function cacheSummary(records: Pick<Usage, 'input' | 'cached' | 'cacheReported'>[]) {
  let input = 0, cached = 0, reported = 0
  for (const row of records) {
    if (!(row.cacheReported ?? row.cached > 0) || row.input < row.cached) continue
    input += row.input
    cached += row.cached
    reported++
  }
  return { reported, cached, uncached: input - cached, rate: input ? cached / input : undefined }
}
export type Conversation = { id: string; entries: Entry[]; draft: string; images: string[]; updated: number }
export type Project = {
  chatId?: string
  chats?: Conversation[]
  deletedChats?: string[]
  id: string
  title: string
  titleKind?: 'project.new' | 'project.default' | 'custom'
  updated: number
  source: string
  entries: Entry[]
  versions: Version[]
  usage: RecordUsage[]
  draft: string
  images: string[]
}
export type Settings = Connection & { models: Model[]; current: string; local: boolean }
// Older settings used an empty effort for every unconfigured model. Remember
// the new default separately so selecting "provider default" remains sticky.
export function restoreSettings(saved: Settings & { effortVersion?: number }): Settings {
  if (saved.effortVersion !== undefined) return saved
  return { ...saved, models: saved.models.map(m =>
    m.effort === '' && m.effortField === 'reasoning_effort' ? { ...m, effort: 'high' } : m) }
}
export function modelLabel(settings: Settings, id: string) {
  return settings.models.find(m => m.id === id)?.alias?.trim() || id
}
export const defaultModel = (id: string): Model => ({
  id, vision: true, effort: 'high', effortField: 'reasoning_effort',
  ...(/^deepseek-flash$/i.test(id.trim())
    ? { context: 1024 * K, output: 384 * K }
    : { context: 256 * K, output: 192 * K }),
})
export const uid = () => crypto.randomUUID()
export const version = (source: string, title: string): Version => ({ id: uid(), time: Date.now(), source, title })
export const message = (error: unknown) => error instanceof Error ? error.message : t('app.failure')
