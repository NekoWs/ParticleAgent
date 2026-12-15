import { matchesLabel, projectTitle, subscribeLanguage, t } from './i18n.ts'
import { StaleProjectError, activate, activeProject, removeProject, listProjects, readProject, saveProject } from './storage.ts'
import { useSyncExternalStore } from 'react'
import { runAgent } from './agent.ts'
import { wantsProduction, type CreationMode } from './production.ts'
import { viewer } from './bridge.ts'
import { maxSourceLength, type SharedView } from './viewer-protocol.ts'
import { isImageFile } from 'particle-viewer/src/ui/share-clipboard.ts'
import { readShareImage } from 'particle-viewer/src/ui/share-image.ts'
import { t as viewerText } from 'particle-viewer/src/i18n/locale.ts'
import { defaultModel, restoreSettings, message, uid, version, type Entry, type Conversation, type Project, type Settings, type RecordUsage } from './types.ts'
import orbit from './orbit.mcfunction?raw'

export const localURL = location.origin + '/__local/v1'
export let localModel: string | undefined
const configKey = 'pa.settings'
type Index = Pick<Project, 'id' | 'title' | 'titleKind' | 'updated'> & { usage: RecordUsage[] }
export type Modal = 'settings' | 'history' | 'versions' | 'skills' | 'usage' | 'project' | 'share'
// An empty reasoning string marks a pending model response. Tool phases omit it.
export type Stream = { text: string; action: string; code: string; reasoning?: string }

function create(titleKind: 'project.new' | 'project.default', source: string): Project {
  return { id: uid(), title:t(titleKind), titleKind, source, updated: Date.now(), draft: '', entries: [], images: [], usage: [],
    versions: [version(source, t('project.initial'))] }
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
  importError?: string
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
let importNumber = 0
export function open(modal?: Modal) {
  importNumber++
  update({ modal, importError: undefined })
  if (modal === 'project' || modal === 'usage') {
    void listProjects().then(projects => update({ projects })).catch(() => update({ failure: true }))
  }
}

export function currentProject() { return state.project }

export async function initialize() {
  const config = await settings()
  subscribeLanguage(() => update({}))
  const initialCode = '# ' + t('project.orbit') + '\n' + orbit
  try {
    const projects = await listProjects()
    const active = await activeProject()
    const project = active && await readProject(active)
    state = { settings: config, projects, project: project || create('project.default', initialCode) }
  } catch {
    state = { settings: config, projects: [], project: create('project.default', initialCode), failure: true }
  }
  showProject(state.project)
  if (!state.projects.some(p => p.id === state.project.id)) persist()
  window.addEventListener('pagehide', () => { if (state.saving) persist() })
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.saving) persist() })
}

function showProject(project: Project) {
  const last = project.versions.at(-1)
  // Rebuild the same trajectory framing on return. The source stays
  // portable and contains no injected camera commands.
  if (last && last.source === project.source && matchesLabel(last.title, 'project.edit'))
    void viewer.validate(project.source, true, true)
  else viewer.show(project.source, true)
}

function persist() {
  clearTimeout(saveTimer)
  update({ saving: true })
  const number = ++saveNumber
  void saveProject(state.project).then(({ index, conflict }) => {
    if (number === saveNumber) update({ projects: index, saving: false, failure: false })
    if (conflict) flash(t('project.conflict'))
  }).catch(error => {
    if (number !== saveNumber) return
    update({ saving: false, failure: true })
    if (error instanceof StaleProjectError) flash(error.message)
  })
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
  } catch { flash(t('project.settingsTemporary')) }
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
  snapshotTimer = window.setTimeout(() => checkpoint(t('project.manual')), 1600)
}

export async function importProjectFile(file: File | undefined, imageOnly = false) {
  const request = ++importNumber
  const start = revision
  const current = () => request === importNumber && start === revision
  const fail = (error: string) => {
    if (!current()) return
    if (state.modal) update({ importError: error })
    else flash(error)
  }
  update({ importError: undefined })
  if (!file) return fail(viewerText('editor.dropMultiple'))
  const image = isImageFile(file)
  if (!image && (imageOnly || !/\.(mcfunction|txt)$/i.test(file.name))) return fail(viewerText('editor.imageOpenError'))
  if (!image && file.size > 1_048_576) return fail(t('dialogs.fileSize'))
  try {
    const result = image ? await readShareImage(file) : { source: await file.text() }
    if (!current()) return
    if (!result || (image && !result.source.trim())) return fail(viewerText('editor.imageOpenError'))
    if (result.source.length > maxSourceLength) return fail(t('agent.codeTooLong'))
    replaceSource(result.source, t('dialogs.imported', { name: file.name }), result)
    if (image) flash(viewerText('editor.imageOpened'))
  } catch (error) {
    fail(image ? viewerText('editor.imageOpenError') : message(error))
  }
}

export function replaceSource(source: string, title: string, view?: SharedView) {
  if (run) stop()
  clearTimeout(editTimer)
  editTimer = 0
  checkpoint(t('project.manual'))
  change({ source })
  checkpoint(title)
  viewer.show(source, true, view)
  open()
}

export function currentChat(p: Project): Conversation {
  return {id:p.chatId ?? p.id,entries:p.entries,draft:p.draft,images:p.images,updated:p.updated}
}

export function chatTitle(chat: Conversation) {
  return (chat.entries.find(e => e.role === 'user')?.text || chat.draft).trim().slice(0,60) || t('chat.empty')
}

function selectChat(chat: Conversation | undefined, chats: Conversation[], deletedChats = state.project.deletedChats) {
  change({chatId:chat?.id ?? uid(), entries:chat?.entries ?? [], draft:chat?.draft ?? '',
    images:chat?.images ?? [], chats, deletedChats},true)
}

export function switchChat(id?: string) {
  const chats = state.project.chats ?? []
  const target = chats.find(c => c.id === id)
  if (id && !target) return open()
  if (run) stop()
  const current = currentChat(state.project)
  const remaining = chats.filter(c => c.id !== id)
  if (current.entries.length || current.images.length || current.draft) remaining.unshift(current)
  selectChat(target,remaining)
  open()
}

export function deleteChat(id: string) {
  const active = currentChat(state.project).id === id
  if (active && run) stop()
  const p = state.project
  const chats = (p.chats ?? []).filter(c => c.id !== id)
  const deleted = [...p.deletedChats ?? [],id]
  if (active) selectChat(chats[0],chats.slice(1),deleted)
  else change({chats,deletedChats:deleted},true)
}

export async function deleteProject(id: string) {
  const active = state.project.id === id
  if (active && run) stop()
  const fallback = create('project.new','')
  const requested = ++switchNumber
  try {
    const projects = await removeProject(id,fallback)
    if (requested !== switchNumber) return
    if (!active) return update({projects})
    const project = await readProject(projects[0].id)
    if (requested !== switchNumber) return
    if (!project) throw new Error(t('project.missing'))
    clearTimeout(snapshotTimer)
    clearTimeout(saveTimer)
    clearTimeout(editTimer)
    editTimer = 0
    saveNumber++
    revision++
    update({project,projects,saving:false,failure:false,modal:undefined})
    showProject(project)
    await activate(project.id)
  } catch { flash(t('project.removeFailed')) }
}

let switchNumber = 0
export async function switchProject(id?: string) {
  const requested = ++switchNumber
  if (id === state.project.id) return open()
  try {
    const project = id ? await readProject(id) : create('project.new', '')
    if (requested !== switchNumber) return
    if (!project) throw new Error(t('project.missing'))
    if (run) stop()
    clearTimeout(editTimer)
    editTimer = 0
    checkpoint(t('project.manual'))
    if (state.saving) persist()
    revision++
    update({ project, modal: undefined, saving:false, failure:false })
    showProject(project)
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
  checkpoint(t('project.progress'))
  append({ role: 'notice', text: interject ? t('project.interrupted') : t('project.stopped') })
  persist()
}

export async function send(mode: CreationMode = 'auto') {
  const { draft, images } = state.project
  if (!draft.trim() && !images.length) return
  const config = state.settings
  const model = config.models.find(m => m.id === config.current)
  if (!model || (!config.local && !config.baseUrl)) return open('settings')
  if (images.length && !model.vision) return flash(t('project.vision'))
  if (run) stop(true)
  if (editTimer) viewer.show(state.project.source)
  clearTimeout(editTimer)
  editTimer = 0
  checkpoint(t('project.manual'))
  const controller = new AbortController()
  run = controller
  const project = state.project
  const prompt = draft.trim() || t('project.imagePrompt')
  const starter = project.titleKind === 'project.default' && !project.entries.length && project.source.endsWith(orbit)
  if (mode === 'auto' && starter && wantsProduction(prompt, false, mode)) mode = 'studio'
  // A replacement for the untouched demonstration should not inherit its
  // scripted camera. Retain the user's view on subsequent revisions.
  let frameStarter = starter && mode === 'studio'
  const user: Entry = { id: uid(), role: 'user', text: prompt, images }
  change({ entries: [...project.entries, user], draft: '', images: [],
    ...((project.titleKind === 'project.new' || (!project.titleKind && matchesLabel(project.title, 'project.new')))
      ? {title:prompt.slice(0, 20), titleKind:'custom' as const} : {}) }, true)
  update({ stream: { text: '', action: '', code: '', reasoning: '' } })
  const connection = config.local ? { baseUrl: localURL, apiKey: '' } : { baseUrl: config.baseUrl, apiKey: config.apiKey }
  try {
    const result = await runAgent(connection, model, project.entries, user, {
      source: () => state.project.source,
      revision: () => revision,
      diagnostic: code => viewer.diagnostic(code),
      validate: (code, audit) => viewer.validate(code, false, audit),
      preview: code => { if (run === controller) viewer.show(code, true) },
      capture: timeline => viewer.capture(timeline, state.project.source),
      filmstrip: options => viewer.filmstrip(options, state.project.source, controller.signal),
      apply(code, reset, audit) {
        controller.signal.throwIfAborted()
        clearTimeout(editTimer)
        editTimer = 0
        checkpoint(t('project.manual'))
        change({ source: code })
        checkpoint(t('project.draft'))
        return viewer.validate(code, reset || (frameStarter && audit), audit).then(result => {
          if (!result.error) frameStarter = false
          return result
        })
      },
      entry: entry => { if (run === controller) append(entry) },
      stream(text, action, code, reasoning) {
        if (run !== controller) return
        const prev = state.stream
        if (prev && prev.text === text && prev.action === action && prev.code === code && prev.reasoning === reasoning) return
        update({ stream: { text, action, code, reasoning } })
      },
      usage(value, partial) {
        const record = { ...value, partial, model: model.id, at: Date.now() }
        if (state.project.id === project.id) change({ usage: [...state.project.usage, record] })
        else void saveProject(project, record).then(({ index }) => update({ projects: index })).catch(() => update({ failure: true }))
      },
    }, controller.signal, mode)
    if (controller.signal.aborted || state.project.id !== project.id) return
    if (result.wrote) {
      const version = state.project.versions.at(-1)
      if (result.error) {
        append({ role: 'error', text: t('status.draft'), detail: result.error, version: version?.id })
      } else if (version?.source === state.project.source && matchesLabel(version.title, 'project.draft')) {
        change({ versions: [...state.project.versions.slice(0, -1), { ...version, title: t('project.edit') }] })
        append({ role: 'notice', text: t('status.submitted'), version: version.id })
      }
    } else if (result.error) append({ role: 'error', text: t('status.failed'), detail: result.error })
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
  try { await navigator.clipboard.writeText(text); flash(t('status.copied')) }
  catch { flash(t('status.noClipboard')) }
}

export async function download() {
  const { source } = state.project
  const title = projectTitle(state.project)
  const { copyCommands, parseCommand } = await import('particle-viewer/src/command/parse.ts')
  const valid = !parseCommand(source).issue
  const content = valid ? copyCommands(source).replace(/^\//gm, '') + '\n' : source
  if (!valid) flash(t('status.downloadDraft'))
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  anchor.download = title.replace(/[\\/:*?"<>|]/g, '_') + '.mcfunction'
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000)
}
