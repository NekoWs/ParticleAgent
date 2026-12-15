import { t } from './i18n.ts'
import { createStore, get } from 'idb-keyval'
import { uid, type Project, type RecordUsage } from './types.ts'

const db = createStore('particle-agent', 'workspaces')
const key = (id: string) => 'project:' + id
type Stored = Project & { revision?: string }
type Index = Pick<Project, 'id' | 'title' | 'titleKind' | 'updated' | 'usage'>
const seen = new Map<string, string | undefined>()
const summary = ({ id, title, titleKind, updated, usage }: Project): Index => ({ id, title, titleKind, updated, usage })

export const listProjects = async () => await get<Index[]>('index', db) ?? []
export const activeProject = () => get<string>('active', db)
export function activate(id: string) {
  return db('readwrite', store => new Promise<void>((resolve,reject) => {
    const request = store.getKey(key(id))
    request.onsuccess = () => { if (request.result) store.put(id,'active') }
    store.transaction.oncomplete = () => request.result ? resolve() : reject(new Error(t('project.missing')))
    store.transaction.onabort = () => reject(store.transaction.error)
  }))
}

export function removeProject(id: string, fallback: Project) {
  return db('readwrite', store => new Promise<Index[]>((resolve,reject) => {
    const listing = store.get('index')
    const active = store.get('active')
    let index: Index[] = []
    active.onsuccess = () => {
      index = (listing.result ?? []).filter((item: Index) => item.id !== id)
      store.delete(key(id))
      store.put(true,'removed:'+id)
      if (!index.length) {
        store.put(fallback,key(fallback.id))
        index.push(summary(fallback))
      }
      store.put(index,'index')
      if (!index.some(p => p.id === active.result)) store.put(index[0].id,'active')
    }
    store.transaction.oncomplete = () => { seen.delete(id); resolve(index) }
    store.transaction.onabort = () => reject(store.transaction.error)
  }))
}
export async function readProject(id: string) {
  const project = await get<Stored>(key(id), db)
  if (project) seen.set(id, project.revision)
  return project
}

// Read the current index in the write transaction so concurrent tabs cannot drop each other's projects.
export class StaleProjectError extends Error {}

export function saveProject(project: Project, lateUsage?: RecordUsage) {
  const id = project.id
  return db('readwrite', store => new Promise<{ index: Index[]; conflict: boolean }>((resolve, reject) => {
    const listing = store.get('index')
    const removed = store.get('removed:'+id)
    const previous = store.get(key(id))
    const revision = uid()
    let conflict = false
    let index: Index[] = []
    previous.onsuccess = () => {
      const stored: Stored | undefined = previous.result
      index = (listing.result ?? []).filter((item: Index) => item.id !== id)
      // A stale tab or a late usage receipt must never resurrect deleted data.
      if (removed.result && lateUsage) return
      if (removed.result || (!lateUsage && stored?.deletedChats?.some(chat => !project.deletedChats?.includes(chat)))) {
        reject(new StaleProjectError(t('project.stale')))
        store.transaction.abort()
        return
      }
      if (!lateUsage && stored && stored.revision !== seen.get(id)) {
        conflict = true
        const backup: Project = { ...stored, id: uid(), titleKind:'custom', title: t('project.otherTab', {title: stored.title}) }
        store.put(backup, key(backup.id))
        index.push(summary(backup))
      }
      const current = lateUsage ? stored ?? project : project
      const next = { ...current, revision, usage: lateUsage ? [...current.usage, lateUsage] : current.usage }
      store.put(next, key(id))
      index.unshift(summary(next))
      store.put(index, 'index')
      if (!lateUsage) store.put(id, 'active')
    }
    store.transaction.oncomplete = () => {
      if (!removed.result) seen.set(id, revision)
      resolve({ index, conflict })
    }
    store.transaction.onabort = () => reject(store.transaction.error)
  }))
}
