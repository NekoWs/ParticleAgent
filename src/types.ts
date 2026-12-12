import type { Usage, Connection, Model } from './api.ts'

export type Version = { id: string; source: string; title: string; time: number }
export type Entry = {
  id: string
  role: 'user' | 'assistant' | 'action' | 'error' | 'notice'
  text: string
  reasoning?: string
  images?: string[]
  detail?: string
  version?: string
  model?: string
}
export type RecordUsage = Usage & { model: string; at: number; partial?: boolean }
export type Project = {
  id: string
  title: string
  updated: number
  source: string
  entries: Entry[]
  versions: Version[]
  usage: RecordUsage[]
  draft: string
  images: string[]
}
export type Settings = Connection & { models: Model[]; current: string; local: boolean }
export function modelLabel(settings: Settings, id: string) {
  return settings.models.find(m => m.id === id)?.alias?.trim() || id
}
export const defaultModel = (id: string): Model => ({
  id, vision: false, context: 32768, output: 4096, effort: '', effortField: 'reasoning_effort',
})
export const uid = () => crypto.randomUUID()
export const version = (source: string, title: string): Version => ({ id: uid(), time: Date.now(), source, title })
export const message = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试'
