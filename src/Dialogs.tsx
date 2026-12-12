import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, CheckCircle2, ChevronRight, Clock3, CodeXml, Copy, FileText, MessageSquare, Plus, RotateCcw, Search, Upload } from 'lucide-react'
import { loadSkill, type SkillFile } from './skill.ts'
import { change, copy, currentProject, flash, open, replaceSource, switchProject, useWorkspace, type Modal } from './workspace.ts'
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
  return <ModalFrame title={<>技能库 <small>Design-Particle-VFX v5.1</small></>} wide>
    <div className="library">
      <aside>
        <div className="field search"><Search/><input type="search" placeholder="搜索示例和语法" value={search} onChange={e => { setSearch(e.target.value); setSelected(undefined) }}/></div>
        <div className="list">
          {!matches.length && <p className="hint">{error || (files.length ? '未找到相关内容' : '加载中…')}</p>}
          {[...new Set(matches.map(f => f.category))].map(category => <section key={category}>
            <h4>{category}</h4>
            {matches.filter(f => f.category === category).map(f =>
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
    {active && <footer><button className="button" onClick={() => copy(active.content)}><Copy/>复制内容</button>
      {source && <button className="button primary" onClick={() => replaceSource(active.content, active.title)}><ArrowUpRight/>载入工作区</button>}</footer>}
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
  return <ModalFrame title="用量统计">
    <div className="modal-scroll usage">
      <div className="switchrow"><button aria-pressed={!all} onClick={() => setAll(false)}>当前对话</button><button aria-pressed={all} onClick={() => setAll(true)}>全部对话</button></div>
      <div className="metrics">
        {[['Token 总量',number(u.total)],['平均输出',u.speed.toFixed(1) + ' t/s'],['输入',number(u.input)],['输出',number(u.output)],['缓存命中率',cache.rate === undefined ? '—' : (100 * cache.rate).toFixed(1) + '%'],['思考',number(u.reasoning)]].map(([k, v]) =>
          <div key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div>
      <p className="hint">{records.length} 次调用 · 累计 {(u.duration / 1000).toFixed(1)} 秒{u.estimated && ' · ≈ 表示含估算值'}</p>
      <p className="hint">{cache.reported
        ? <>缓存命中 {number(cache.cached)} · 未命中 {number(cache.uncached)} · 按 {cache.reported} 次有缓存数据的输入 Token 计算</>
        : '服务未返回可用的缓存统计'}</p>
      {records.map((r,i) => <div className="usage-detail" key={i}>
        <b title={r.model}>{modelLabel(settings, r.model)}</b><small>{timestamp(r.at)}{r.partial && ' · 未完成'}</small>
        <span>{r.estimated && '≈ '}↑ {number(r.input)}　↓ {number(r.output)}　{(r.cacheReported ?? r.cached > 0) && <>缓存 {number(r.cached)}　</>}{r.tokensPerSecond.toFixed(1)} t/s　首字 {(r.firstTokenMs / 1000).toFixed(2)} s</span>
        {!!(r.compressedTurns || r.compressedRounds) && <span>
          已压缩 {[r.compressedTurns && r.compressedTurns + ' 轮历史对话', r.compressedRounds && r.compressedRounds + ' 轮工具记录'].filter(Boolean).join('、')}
        </span>}
      </div>)}
    </div>
  </ModalFrame>
}

function ProjectDialog() {
  const { project } = useWorkspace()
  const [title, setTitle] = useState(project.title)
  const rename = () => { if (title.trim()) { change({ title: title.trim() }, true); open() } }
  return <ModalFrame title="工作区">
    <div className="modal-scroll settings">
      <label>名称<input value={title} maxLength={80} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') rename() }}/></label>
      <label className="button import"><Upload/>导入 .mcfunction<input hidden type="file" accept=".mcfunction,.txt" onChange={async e => {
        const file = e.target.files?.[0]
        if (!file) return
        if (file.size > 1_048_576) return flash('文件过大，请选择 1 MB 以内的代码')
        try {
          const source = await file.text()
          if (currentProject().id === project.id) replaceSource(source, '导入 ' + file.name)
        } catch (e) { flash(message(e)) }
      }}/></label>
      <button className="button" onClick={() => open('versions')}><Clock3/>版本记录<ChevronRight/></button>
    </div><footer><button className="button primary" onClick={rename} disabled={!title.trim()}><Check/>保存名称</button></footer>
  </ModalFrame>
}

function History({ versions }: { versions: boolean }) {
  const { project, projects } = useWorkspace()
  return <ModalFrame title={versions ? '版本记录' : '历史对话'}>
    <div className="modal-scroll history">
      {versions ? [...project.versions].reverse().map(v => <div className="history-record" key={v.id}>
        <details><summary><span>{v.title}</span><small>{timestamp(v.time)} · {v.source.split('\n').length} 行</small></summary>
          <pre>{v.source || '空白代码'}</pre></details>
        <Icon title="恢复此版本" disabled={v.source === project.source} onClick={() => replaceSource(v.source, '恢复 · ' + v.title)}>{v.source === project.source ? <CheckCircle2/> : <RotateCcw/>}</Icon>
      </div>) : [...projects].sort((a,b) => b.updated - a.updated).map(p => <button className="history-record" key={p.id} onClick={() => p.id === project.id ? open() : switchProject(p.id)}>
        <MessageSquare/><span>{p.title}<small>{timestamp(p.updated)}</small></span>{project.id === p.id ? <Check/> : <ChevronRight/>}
      </button>)}
    </div>
    {!versions && <footer><button className="button primary" onClick={() => switchProject()}><Plus/>新建对话</button></footer>}
  </ModalFrame>
}

function DialogContent({ modal }: { modal: Modal }) {
  switch(modal) {
    case 'settings': return <ModelSettings/>
    case 'usage': return <Usage/>
    case 'project': return <ProjectDialog/>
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
