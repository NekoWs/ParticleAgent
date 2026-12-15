import { projectTitle, t, translateLabel } from './i18n.ts'
import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, CheckCircle2, ChevronRight, Clock3, CodeXml, Copy, FileText, Folder, Trash2, MessageSquare, Plus, RotateCcw, Search } from 'lucide-react'
import { loadSkill, skillVersion, type SkillFile } from './skill.ts'
import { change, copy, open, replaceSource, currentChat, chatTitle, deleteChat, deleteProject, switchChat, switchProject, useWorkspace, type Modal } from './workspace.ts'
import { ImportFile, ShareDialog } from './Share.tsx'
import { cacheSummary, message, modelLabel, type RecordUsage } from './types.ts'
import { Icon, ModalActive, ModalFrame, number, timestamp } from './ui.tsx'
import { ModelSettings } from './Settings.tsx'
import { exitRetention, reduceMotion } from './presence.ts'

function Skills() {
  const [files, setFiles] = useState<SkillFile[]>([])
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<SkillFile>()
  useEffect(() => {
    loadSkill().then(items => {
      setFiles(items)
      setSelected(items.find(f => f.path.endsWith('armillary-orbits.mcfunction')))
    }).catch(e => setError(message(e)))
  }, [])
  const query = search.trim().toLowerCase()
  const direct = (f: SkillFile) => [f.path, f.title, f.category].some(s => s.toLowerCase().includes(query))
  const matches = files.filter(f => direct(f) || f.content.toLowerCase().includes(query))
    .sort((a, b) => Number(direct(b)) - Number(direct(a)))
  const active = selected && matches.includes(selected) ? selected : matches[0]
  const source = active?.path.endsWith('.mcfunction')
  const categories = new Map<string, SkillFile[]>()
  for (const file of matches) {
    const group = categories.get(file.category)
    if (group) group.push(file)
    else categories.set(file.category, [file])
  }
  return <ModalFrame title={<>{t('dialogs.skills')} <small>Design-Particle-VFX v{skillVersion}</small></>} wide>
    <div className="library">
      <aside>
        <div className="field search"><Search/><input type="search" placeholder={t('dialogs.search')} aria-label={t('dialogs.search')} value={search} onChange={e => { setSearch(e.target.value); setSelected(undefined) }}/></div>
        <div className="list">
          {!matches.length && <p className="hint">{translateLabel(error) || (files.length ? t('dialogs.noResults') : t('dialogs.loading'))}</p>}
          {[...categories].map(([category, group]) => <section key={group[0].path}>
            <h4>{category}</h4>
            {group.map(f =>
              <button key={f.path} aria-pressed={active === f} onClick={() => setSelected(f)} title={f.path}>
                {f.path.endsWith('.md') ? <FileText/> : <CodeXml/>}<span>{f.title}</span></button>)}
          </section>)}
        </div>
      </aside>
      {active && <article key={active.path}>
        <h3>{active.title}</h3><small>{active.path}</small>
        {active.preview && <img src={active.preview} alt={active.title}/>}
        <pre>{active.content}</pre>
      </article>}
    </div>
    {active && <footer><button className="button" onClick={() => copy(active.content)}><Copy/>{t('dialogs.copyContent')}</button>
      {source && <button className="button primary" onClick={() => replaceSource(active.content, active.title)}><ArrowUpRight/>{t('dialogs.loadSource')}</button>}</footer>}
  </ModalFrame>
}

export function totals(records: RecordUsage[]) {
  const sum = (k: 'input' | 'output' | 'cached' | 'reasoning' | 'durationMs') => records.reduce((n, u) => n + u[k], 0)
  const output = sum('output')
  const seconds = records.reduce((s, r) => s + (r.tokensPerSecond > 0 ? r.output / r.tokensPerSecond : 0), 0)
  return { input: sum('input'), output, cached: sum('cached'), reasoning: sum('reasoning'), speed: seconds ? output / seconds : 0,
    total: sum('input') + output, estimated: records.some(r => r.estimated), duration: sum('durationMs') }
}

function Usage() {
  const { project, projects, settings } = useWorkspace()
  const [all, setAll] = useState(false)
  const records = [...project.usage, ...(all ? projects.filter(p => p.id !== project.id).flatMap(p => p.usage) : [])].sort((a, b) => b.at - a.at)
  const u = totals(records)
  const cache = cacheSummary(records)
  const metrics = [
    ['dialogs.totalTokens', number(u.total)],
    ['dialogs.averageOutput', t('chat.tokenSpeed', { speed: u.speed.toFixed(1) })],
    ['dialogs.input', number(u.input)],
    ['dialogs.output', number(u.output)],
    ['dialogs.cacheRate', cache.rate === undefined ? '—' : (100 * cache.rate).toFixed(1) + '%'],
    ['dialogs.reasoning', number(u.reasoning)],
  ] as const
  return <ModalFrame title={t('dialogs.usage')}>
    <div className="modal-scroll usage">
      <div className="switchrow"><button aria-pressed={!all} onClick={() => setAll(false)}>{t('dialogs.thisChat')}</button><button aria-pressed={all} onClick={() => setAll(true)}>{t('dialogs.allChats')}</button></div>
      <div className="metrics">
        {metrics.map(([key, value]) => <div key={key}><span>{t(key)}</span><strong>{value}</strong></div>)}
      </div>
      <p className="hint">{t('dialogs.requests', { count: records.length, seconds: (u.duration / 1000).toFixed(1) })}{u.estimated && t('dialogs.estimated')}</p>
      <p className="hint">{cache.reported
        ? t('dialogs.cacheSummary', { cached: number(cache.cached), uncached: number(cache.uncached), count: cache.reported })
        : t('dialogs.noCache')}</p>
      {records.map((r,i) => <div className="usage-detail" key={i}>
        <b title={r.model}>{modelLabel(settings, r.model)}</b><small>{timestamp(r.at)}{r.partial && t('dialogs.partial')}</small>
        <span>{r.estimated && '≈ '}↑ {number(r.input)}　↓ {number(r.output)}　{(r.cacheReported ?? r.cached > 0) && <>{t('dialogs.cached', { count: number(r.cached) })}　</>}{t('chat.tokenSpeed', { speed: r.tokensPerSecond.toFixed(1) })}　{t('dialogs.firstToken', { seconds: (r.firstTokenMs / 1000).toFixed(2) })}</span>
        {!!(r.compressedTurns || r.compressedRounds) && <span>
          {t('dialogs.compressed', { history: [r.compressedTurns && t('dialogs.compressedChats', { count: r.compressedTurns }), r.compressedRounds && t('dialogs.compressedTools', { count: r.compressedRounds })].filter(Boolean).join(t('dialogs.listJoiner')) })}
        </span>}
      </div>)}
    </div>
  </ModalFrame>
}

function RecordList({projects = false}: {projects?: boolean}) {
  const {project, projects: index} = useWorkspace()
  const [confirm,setConfirm] = useState<string>()
  const [busy,setBusy] = useState(false)
  const current = currentChat(project)
  const rows = projects
    ? [project,...index.filter(p => p.id !== project.id).sort((a,b) => b.updated-a.updated)]
        .map(p => ({id:p.id, name:projectTitle(p), time:p.updated, active:p.id === project.id}))
    : [current,...project.chats ?? []].map(c => ({id:c.id,name:chatTitle(c),time:c.updated,active:c.id === current.id}))
  const Glyph = projects ? Folder : MessageSquare
  return <div className="record-list">{rows.map(({id,name,time,active}) =>
    <div className={'record-item'+(active?' current':'')} key={id}>
      {confirm === id ? <div className="delete-prompt" role="alert">
        <p>{t(projects ? 'project.confirm' : 'chat.confirm',{name})}</p>
        <button className="button" disabled={busy} onClick={() => setConfirm(undefined)}>{t('manage.cancel')}</button>
        <button className="button danger" disabled={busy} onClick={async () => {
          setBusy(true)
          if (projects) await deleteProject(id)
          else deleteChat(id)
          setConfirm(undefined)
          setBusy(false)
        }}>{t('manage.remove')}</button>
      </div> : <>
        <button className="history-record" aria-current={active} disabled={busy}
          onClick={() => projects ? switchProject(id) : switchChat(id)}>
          <Glyph/><span>{name}<small>{timestamp(time)}</small></span>{active ? <Check/> : <ChevronRight/>}
        </button>
        <Icon className="delete-record" disabled={busy} title={t(projects ? 'project.delete' : 'chat.delete')} onClick={() => setConfirm(id)}><Trash2/></Icon>
      </>}
    </div>)}</div>
}

function ProjectDialog() {
  const { project } = useWorkspace()
  const [editedTitle, setTitle] = useState<string>()
  const title = editedTitle ?? projectTitle(project)
  const rename = () => { if (title.trim()) { if (editedTitle !== undefined) change({ title: title.trim(), titleKind:'custom' }, true); open() } }
  return <ModalFrame title={t('dialogs.workspace')}>
    <div className="modal-scroll settings">
      <label>{t('dialogs.name')}<input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') rename() }}/></label>
      <ImportFile/>
      <button className="button" onClick={() => open('versions')}><Clock3/>{t('dialogs.versions')}<ChevronRight/></button>
      <div className="project-list-head"><strong>{t('project.list')}</strong>
        <button className="button" onClick={() => switchProject()}><Plus/>{t('project.create')}</button>
      </div>
      <RecordList projects/>
    </div><footer><button className="button primary" onClick={rename} disabled={!title.trim()}><Check/>{t('dialogs.saveName')}</button></footer>
  </ModalFrame>
}

function History({ versions }: { versions: boolean }) {
  const { project } = useWorkspace()
  return <ModalFrame title={versions ? t('dialogs.versions') : t('chat.history')}>
    <div className="modal-scroll history">
      {versions ? [...project.versions].reverse().map(v => <div className="history-record" key={v.id}>
        <details><summary><span>{translateLabel(v.title)}</span><small>{timestamp(v.time)} · {t('dialogs.lineCount', { count: v.source.split('\n').length })}</small></summary>
          <pre>{v.source || t('dialogs.emptyCode')}</pre></details>
        <Icon title={t('dialogs.restore')} disabled={v.source === project.source} onClick={() => replaceSource(v.source, t('dialogs.restored', { name: v.title }))}>{v.source === project.source ? <CheckCircle2/> : <RotateCcw/>}</Icon>
      </div>) : <><p className="chat-scope">{t('chat.scope',{name:projectTitle(project)})}</p><RecordList/></>}
    </div>
    {!versions && <footer><button className="button primary" onClick={() => switchChat()}><Plus/>{t('chat.new')}</button></footer>}
  </ModalFrame>
}

function DialogContent({ modal }: { modal: Modal }) {
  switch(modal) {
    case 'settings': return <ModelSettings/>
    case 'usage': return <Usage/>
    case 'project': return <ProjectDialog/>
    case 'share': return <ShareDialog/>
    case 'skills': return <Skills/>
    case 'versions': return <History versions/>
    case 'history': return <History versions={false}/>
  }
}

type DialogEntry = { modal: Modal; id: number }

export function Dialogs() {
  const { modal } = useWorkspace()
  const [state, setState] = useState<{ current?: DialogEntry; exiting?: DialogEntry; id: number }>(
    () => ({ current: modal ? { modal, id: 0 } : undefined, id: 0 }),
  )
  if (modal !== state.current?.modal) {
    const id = state.id + 1
    setState({ current: modal ? { modal, id } : undefined, exiting: reduceMotion() ? undefined : state.current, id })
  }

  const { current, exiting } = state
  useEffect(() => {
    if (!exiting) return
    const timer = window.setTimeout(() => {
      setState(value => value.exiting === exiting ? { ...value, exiting: undefined } : value)
    }, exitRetention)
    return () => window.clearTimeout(timer)
  }, [exiting])

  return [exiting, current].map(entry => entry && <ModalActive.Provider key={entry.id} value={entry === current}>
    <DialogContent modal={entry.modal}/>
  </ModalActive.Provider>)
}
