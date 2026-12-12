import { activate, activeProject, listProjects, readProject, saveProject } from './storage.ts'
import { useSyncExternalStore } from 'react'
import { runAgent } from './agent.ts'
import { viewer } from './bridge.ts'
import { defaultModel, restoreSettings, message, uid, version, type Entry, type Project, type Settings, type RecordUsage } from './types.ts'
import orbit from './orbit.mcfunction?raw'

export const localURL = location.origin + '/__local/v1'
export let localModel: string | undefined
const configKey = 'pa.settings'
type Index = Pick<Project, 'id' | 'title' | 'updated'> & { usage: RecordUsage[] }
export type Modal = 'settings' | 'history' | 'versions' | 'skills' | 'usage' | 'project'
// An empty reasoning string marks a pending model response. Tool phases omit it.
export type Stream = { text: string; action: string; code: string; reasoning?: string }

function create(title: string, source: string): Project {
  return { id: uid(), title, source, updated: Date.now(), draft: '', entries: [], images: [], usage: [],
    versions: [version(source, '初始版本')] }
}

async function settings(): Promise<Settings> {
  if (import.meta.env.DEV) {
    try {
      const response = await fetch('/__local/profile', { headers: { 'X-ParticleAgent': '1' } })
      const profile = await response.json()
      if (profile.available) localModel = profile.model
    } catch { /* Run without a local environment. */ }
  }
  let saved: Settings | undefined
  try { saved = JSON.parse(localStorage.getItem(configKey) || 'null') } catch { /* Use defaults. */ }
  if (saved && Array.isArray(saved.models) && (!saved.local || localModel !== undefined)) return restoreSettings(saved)
  return { local: localModel !== undefined, baseUrl: '', apiKey: '',
    models: localModel ? [defaultModel(localModel)] : [], current: localModel ?? '' }
}

type AppState = {
  project: Project
  projects: Index[]
  settings: Settings
  stream?: Stream
  modal?: Modal
  toast?: string
  saving?: boolean
  failure?: boolean
}

let state: AppState
let run: AbortController | undefined
let flashTimer: number
let editTimer: number
let snapshotTimer: number
let saveTimer: number
let saveNumber = 0
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn) }
export function useWorkspace() { return useSyncExternalStore(subscribe, () => state) }
function update(change: Partial<AppState>) {
  state = { ...state, ...change }
  listeners.forEach(fn => fn())
}
export function flash(toast: string) {
  update({ toast })
  clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => update({ toast: undefined }), 3000)
}
export function open(modal?: Modal) {
  update({ modal })
  if (modal === 'history' || modal === 'usage') {
    void listProjects().then(projects => update({ projects })).catch(() => update({ failure: true }))
  }
}

export function currentProject() { return state.project }

export async function initialize() {
  const config = await settings()
  try {
    const projects = await listProjects()
    const active = await activeProject()
    const project = active && await readProject(active)
    state = { settings: config, projects, project: project || create('流光星环', orbit) }
  } catch {
    state = { settings: config, projects: [], project: create('流光星环', orbit), failure: true }
  }
  viewer.show(state.project.source, true)
  if (!state.projects.some(p => p.id === state.project.id)) persist()
  window.addEventListener('pagehide', () => { if (state.saving) persist() })
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.saving) persist() })
}

function persist() {
  clearTimeout(saveTimer)
  update({ saving: true })
  const number = ++saveNumber
  void saveProject(state.project).then(({ index, conflict }) => {
    if (number === saveNumber) update({ projects: index, saving: false, failure: false })
    if (conflict) flash('其他标签页的修改已保留为独立对话')
  }).catch(() => update({ saving: false, failure: true }))
}

let revision = 0
export function change(fields: Partial<Project>, immediately = false) {
  if (fields.source !== undefined && fields.source !== state.project.source) revision++
  update({ project: { ...state.project, ...fields, updated: Date.now() }, saving: true })
  ++saveNumber
  clearTimeout(saveTimer)
  if (immediately) persist()
  else saveTimer = window.setTimeout(persist, 140)
}

export function configure(settings: Settings) {
  try {
    localStorage.setItem(configKey, JSON.stringify({ ...settings, effortVersion: 1 }))
  } catch { flash('浏览器存储不可用，模型设置仅本次有效') }
  update({ settings, modal: undefined })
}

function append(entry: Omit<Entry, 'id'>) {
  change({ entries: [...state.project.entries, { id: uid(), ...entry }] })
}

export function checkpoint(title: string) {
  clearTimeout(snapshotTimer)
  const { versions, source } = state.project
  if (versions.at(-1)?.source === source) return versions.at(-1)!.id
  const next = version(source, title)
  change({ versions: [...versions, next] }, true)
  return next.id
}

export function edit(source: string) {
  change({ source })
  clearTimeout(editTimer)
  editTimer = window.setTimeout(() => { editTimer = 0; viewer.show(source) }, 165)
  clearTimeout(snapshotTimer)
  snapshotTimer = window.setTimeout(() => checkpoint('手动编辑'), 1600)
}

export function replaceSource(source: string, title: string) {
  if (run) stop()
  clearTimeout(editTimer)
  editTimer = 0
  checkpoint('手动编辑')
  change({ source })
  checkpoint(title)
  viewer.show(source, true)
  open()
}

let switchNumber = 0
export async function switchProject(id?: string) {
  const requested = ++switchNumber
  if (id === state.project.id) return open()
  try {
    const project = id ? await readProject(id) : create('新对话', '')
    if (requested !== switchNumber) return
    if (!project) throw new Error('未找到本地对话')
    if (run) stop()
    clearTimeout(editTimer)
    editTimer = 0
    checkpoint('手动编辑')
    if (state.saving) persist()
    revision++
    update({ project, modal: undefined })
    viewer.show(project.source, true)
    if (id) await activate(id)
    else persist()
  } catch (e) { flash(message(e)) }
}

export function stop(interject = false) {
  if (!run) return
  const old = run
  run = undefined
  old.abort()
  if (state.stream?.text || state.stream?.reasoning) append({ role: 'assistant', text: state.stream.text, reasoning: state.stream.reasoning, model: state.settings.current })
  update({ stream: undefined })
  viewer.show(state.project.source)
  checkpoint('中断时的进度')
  append({ role: 'notice', text: interject ? '已插话，保留上次修改' : '已停止' })
  persist()
}

export async function send() {
  const { draft, images } = state.project
  if (!draft.trim() && !images.length) return
  const config = state.settings
  const model = config.models.find(m => m.id === config.current)
  if (!model || (!config.local && !config.baseUrl)) return open('settings')
  if (images.length && !model.vision) return flash('请在模型设置中启用图片输入')
  if (run) stop(true)
  if (editTimer) viewer.show(state.project.source)
  clearTimeout(editTimer)
  editTimer = 0
  checkpoint('手动编辑')
  const controller = new AbortController()
  run = controller
  const project = state.project
  const prompt = draft.trim() || '根据参考图设计粒子特效'
  const user: Entry = { id: uid(), role: 'user', text: prompt, images }
  change({ entries: [...project.entries, user], draft: '', images: [],
    title: project.title === '新对话' ? prompt.slice(0, 20) : project.title }, true)
  update({ stream: { text: '', action: '', code: '', reasoning: '' } })
  const connection = config.local ? { baseUrl: localURL, apiKey: '' } : { baseUrl: config.baseUrl, apiKey: config.apiKey }
  try {
    const result = await runAgent(connection, model, project.entries, user, {
      source: () => state.project.source,
      revision: () => revision,
      diagnostic: code => viewer.diagnostic(code),
      validate: code => viewer.validate(code, false),
      preview: code => viewer.show(code, true),
      capture: timeline => viewer.capture(timeline, state.project.source),
      filmstrip: options => viewer.filmstrip(options, state.project.source, controller.signal),
      apply(code, reset) {
        clearTimeout(editTimer)
        editTimer = 0
        checkpoint('手动编辑')
        change({ source: code })
        checkpoint('Agent 草稿')
        return viewer.validate(code, reset)
      },
      entry: append,
      stream(text, action, code, reasoning) {
        const prev = state.stream
        if (prev && prev.text === text && prev.action === action && prev.code === code && prev.reasoning === reasoning) return
        update({ stream: { text, action, code, reasoning } })
      },
      usage(value, partial) {
        const record = { ...value, partial, model: model.id, at: Date.now() }
        if (state.project.id === project.id) change({ usage: [...state.project.usage, record] })
        else void saveProject(project, record).then(({ index }) => update({ projects: index })).catch(() => update({ failure: true }))
      },
    }, controller.signal)
    if (controller.signal.aborted || state.project.id !== project.id) return
    if (result.wrote) {
      const version = state.project.versions.at(-1)
      if (result.error) {
        append({ role: 'error', text: '未提交，已保留草稿', detail: result.error, version: version?.id })
      } else if (version?.source === state.project.source && version.title === 'Agent 草稿') {
        change({ versions: [...state.project.versions.slice(0, -1), { ...version, title: 'Agent 修改' }] })
        append({ role: 'notice', text: '已提交修改', version: version.id })
      }
    } else if (result.error) append({ role: 'error', text: '未通过校验', detail: result.error })
  } catch (e) {
    if (!controller.signal.aborted) append({ role: 'error', text: message(e) })
  } finally {
    if (run === controller) {
      run = undefined
      update({ stream: undefined })
      persist()
    }
  }
}

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); flash('已复制') }
  catch { flash('无法访问剪贴板，请手动复制') }
}

export async function download() {
  const { title, source } = state.project
  const { copyCommands, parseCommand } = await import('particle-viewer/src/command/parse.ts')
  const valid = !parseCommand(source).issue
  const content = valid ? copyCommands(source).replace(/^\//gm, '') + '\n' : source
  if (!valid) flash('代码有错误，已按原文下载草稿')
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  anchor.download = title.replace(/[\\/:*?"<>|]/g, '_') + '.mcfunction'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}
