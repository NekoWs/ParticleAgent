import { t, language, matchesLabel, translateLabel } from './i18n.ts'
import { Fragment, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ArrowUp, ArrowUpRight, Check, ChevronDown, CircleAlert, CircleCheck, Cpu, GripVertical, History, ImagePlus, ListCollapse, LoaderCircle, MessageSquare, Orbit, Palette, Plus, Settings2, Sparkles, Square, WandSparkles, X } from 'lucide-react'
import type { CreationMode } from './production.ts'
import { change, configure, currentProject, flash, open, send, stop, switchChat, chatTitle, currentChat, useWorkspace, type Stream } from './workspace.ts'
import { type Entry, message, modelLabel } from './types.ts'
import { Icon, number } from './ui.tsx'
import { DockButton } from './Dock.tsx'
import { totals } from './Dialogs.tsx'
import { compactTokens } from './tokens.ts'
import { useExitPresence } from './presence.ts'
import './reasoning.css'

const prompts = [
  [Palette, 'chat.sunset', 'chat.sunsetPrompt', 'chat.sunsetShort'],
  [Orbit, 'chat.helix', 'chat.helixPrompt', 'chat.helixShort'],
  [WandSparkles, 'chat.circle', 'chat.circlePrompt', 'chat.circleShort'],
] as const

function Constellation() {
  return <svg className="constellation" viewBox="0 0 124 88" aria-hidden>
    <defs>
      <radialGradient id="halo"><stop stopColor="currentColor" stopOpacity=".12"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
    </defs>
    <ellipse cx="62" cy="43" rx="58" ry="43" fill="url(#halo)"/>
    <g transform="translate(61 44) rotate(-25)">
      <ellipse rx="46" ry="14" stroke="currentColor" strokeOpacity=".52" strokeWidth="1" fill="none" strokeDasharray="1 3"/>
      <ellipse rx="38" ry="23" stroke="currentColor" strokeOpacity=".27" strokeWidth=".9" fill="none" strokeDasharray="2 4"/>
      <circle cx="46" cy="0" r="2.4" fill="currentColor"/><circle cx="-33" cy="-11" r="2.3" fill="currentColor"/>
      <circle cx="-17" cy="21" r="1.6" fill="currentColor"/>
    </g>
    <path d="M60 19Q63 40 82 43Q63 46 60 67Q57 46 38 43Q57 40 60 19" fill="currentColor"/>
    <path d="M83 12Q84 20 91 21Q84 22 83 30Q82 22 75 21Q82 20 83 12M32 55Q33 61 39 62Q33 63 32 69Q31 63 25 62Q31 61 32 55" fill="currentColor"/>
    <g fill="currentColor"><circle cx="44" cy="18" r="1.6"/><circle cx="91" cy="55" r="1.4"/><circle cx="104" cy="44" r=".9"/><circle cx="14" cy="46" r="1"/><circle cx="75" cy="68" r="1.3"/></g>
  </svg>
}
function Welcome({ choose }: { choose(text: string): void }) {
  const { project } = useWorkspace()
  return <div className="welcome">
    <Constellation/>
    <h2>{t('chat.welcome')}</h2>
    <p>{t('chat.welcomeHint')}</p>
    <div className="prompts">
      {prompts.slice(project.source.includes('stardust') ? 0 : 1).map(([Glyph, label, text, short]) =>
        <button key={label} aria-label={t(label)} onClick={() => choose(t(text))}><Glyph/><span>{t(label)}</span><span className="short">{t(short)}</span><ArrowUpRight/></button>)}
    </div>
  </div>
}

function Reasoning({ text, live = false }: { text?: string; live?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const id = useId()
  const visible = text !== undefined
  useLayoutEffect(() => {
    if (expanded) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded, visible])
  useLayoutEffect(() => {
    if (!live || !expanded) return
    if (!text) follow.current = true
    const box = content.current
    if (box && follow.current) box.scrollTop = box.scrollHeight
  }, [text, expanded, live])
  // Keep the live disclosure mounted across tool calls, without showing an
  // empty panel while a tool is running.
  if (!visible) return null
  return <div className="reasoning" ref={panel}>
    <button type="button" className="reasoning-toggle" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
      {live && <LoaderCircle className="spin" aria-hidden="true"/>}
      {expanded ? t('chat.hideReasoning') : t('chat.showReasoning')}<ChevronDown aria-hidden="true"/>
    </button>
    <div className="reasoning-text" ref={content} id={id} hidden={!expanded} tabIndex={expanded ? 0 : undefined}
      onScroll={live ? e => {
        const box = e.currentTarget
        follow.current = box.scrollHeight - box.clientHeight - box.scrollTop < 12
      } : undefined}>
      {expanded && (text || <span className="reasoning-wait">{t('chat.reasoningWait')}</span>)}
    </div>
  </div>
}

function ToolNotice({ text, detail, role, images }: { text: string; detail: string; images?: string[]; role: 'action' | 'error' | 'warning' }) {
  const [expanded, setExpanded] = useState(true)
  const id = useId()
  return <div className={'event tool-event ' + role}>
    <button type="button" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {role === 'action' ? <Check/> : <CircleAlert/>}{translateLabel(text)}<ChevronDown className="tool-arrow"/>
    </button>
    <small id={id} hidden={!expanded}>{translateLabel(detail)}</small>
    {expanded && images?.length && <details className="capture-review">
      <summary>{t('chat.reviewCapture')}</summary>
      {images.map((image,i) => <a key={i} href={image} download={'preview-' + (i + 1) + '.jpg'} title={t('chat.download')}>
        <img loading="lazy" src={image} alt={t('chat.capturePage', { name: translateLabel(text), count: i + 1 })}/>
      </a>)}
    </details>}
  </div>
}

const Row = memo(function Row({ entry, label, showName }: { entry: Entry; showName?: boolean; label?: string; locale: ReturnType<typeof language> }) {
  const { role, text, images, detail, model, reasoning, version } = entry
  if (role === 'user') return <div className="user-bubble">
    {images?.map((url,i) => <img src={url} key={i} alt={t('chat.reference')}/>)}{text}</div>
  if (role === 'assistant') return <div className="answer">
    {showName && <div className="answer-name" title={model}><Sparkles/> {label || 'ParticleAgent'}</div>}
    {reasoning && <Reasoning text={reasoning}/>}
    <Markdown skipHtml components={{ img: () => null, a: ({children}) => <span>{children}</span> }}>{text}</Markdown>
  </div>
  if (detail && !version && (role === 'action' || role === 'error' || role === 'warning'))
    return <ToolNotice text={text} detail={detail} role={role} images={images}/>
  return <div className={'event ' + role}>
    {role === 'error' ? <CircleAlert/> : role === 'action' ? <Check/> : <CircleCheck/>}
    <span>{translateLabel(text)}{detail && <small>{translateLabel(detail)}</small>}</span>
    {version && <button className="link" onClick={() => open('versions')}>{t('chat.viewVersion')}</button>}
  </div>
})

type Block = { id: string; entry: Entry; showName: boolean } | { id: string; actions: Entry[] }
type Turn = { id: string; blocks: Block[] }

function isToolEntry(entry: Entry) {
  if (entry.version) return false
  return entry.role === 'action' || entry.role === 'warning' ||
    // Historic tool failures carry details. Run-level failures either have
    // their own fixed status or carry only a message.
    (entry.role === 'error' && !!entry.detail && !matchesLabel(entry.text, 'status.failed') && !matchesLabel(entry.text, 'status.draft'))
}

function groupTurns(entries: Entry[]): Turn[] {
  const turns: Turn[] = []
  let turn: Turn | undefined
  let lastModel: string | undefined
  for (const entry of entries) {
    if (!turn || entry.role === 'user') {
      turn = { id: entry.id, blocks: [] }
      lastModel = undefined
      turns.push(turn)
    }
    // Reasoning-only replies also end the preceding group.
    const previous = turn.blocks.at(-1)
    if (isToolEntry(entry)) {
      if (previous && 'actions' in previous) previous.actions.push(entry)
      else turn.blocks.push({ id: turn.id + ':' + turn.blocks.length, actions: [entry] })
    } else {
      const name = entry.model ?? ''
      turn.blocks.push({ id: entry.id, entry, showName: entry.role === 'assistant' && name !== lastModel })
      if (entry.role === 'assistant') lastModel = name
    }
  }
  return turns
}

function TurnActions({ actions, active, expanded, toggle }: {
  actions: Entry[]; active?: string; expanded: boolean; toggle(): void
}) {
  const id = useId()
  const latest = actions.at(-1)
  const text = translateLabel(active || latest?.text || '')
  const tone = active ? '' : latest?.role ?? ''
  const Glyph = active ? LoaderCircle : tone === 'error' || tone === 'warning' ? CircleAlert : Check
  const count = actions.length + Number(!!active)
  return <div className="turn-actions">
    <button type="button" className="event turn-actions-toggle" data-tone={expanded ? undefined : tone}
      aria-expanded={expanded} aria-controls={id}
      aria-label={expanded ? t('chat.foldTurn') : t('chat.unfoldTurn', { name: text })}
      title={expanded ? t('chat.foldTurn') : text} onClick={toggle}>
      {expanded ? <ListCollapse aria-hidden="true"/> : <Glyph aria-hidden="true" className={active ? 'spin' : undefined}/>}
      <span>{expanded ? t('chat.actions', { count }) : text}</span>
      {!expanded && count > 1 && <small className="action-count">{count}</small>}
      <ChevronDown aria-hidden="true" className="turn-actions-arrow"/>
    </button>
    <div id={id} className="turn-actions-list" hidden={!expanded}>
      {actions.map(entry => <Row key={entry.id} entry={entry} locale={language()}/>)}
      {active && <div className="event"><LoaderCircle aria-hidden="true" className="spin"/>{translateLabel(active)}</div>}
    </div>
  </div>
}

const creationModes = [
  ['auto', 'production.shortAuto', 'production.auto', 'production.autoHelp', Sparkles],
  ['studio', 'production.shortStudio', 'production.studio', 'production.studioHelp', WandSparkles],
  ['quick', 'production.shortQuick', 'production.quick', 'production.quickHelp', ArrowUpRight],
] as const
function ModePicker({ value, select }: { value: CreationMode; select: (mode: CreationMode) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const present = useExitPresence(open || undefined)
  const [, short, label, help, Glyph] = creationModes.find(([mode]) => mode === value)!
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])
  function close() {
    setOpen(false)
    trigger.current?.focus({preventScroll:true})
  }
  return <div className="mode-picker" ref={ref}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); close() } }}>
    <button ref={trigger} type="button" title={t(help)} aria-label={t('production.pick') + ' · ' + t(label)}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <Glyph/><span>{t(short)}</span><ChevronDown/>
    </button>
    {present && <div id={id} className="popover floating-surface mode-list" inert={!open}>
      {creationModes.map(([mode,, name, hint, Icon]) => <button key={mode} type="button" aria-pressed={value === mode}
        aria-label={t(name)} onClick={() => { select(mode); close() }}>
        <Icon/><span>{t(name)}<small>{t(hint)}</small></span>{value === mode && <Check/>}
      </button>)}
    </div>}
  </div>
}

function ModelPicker() {
  const { settings } = useWorkspace()
  const [menu, toggle] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const present = useExitPresence(menu || undefined)
  useEffect(() => {
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) toggle(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  function close() {
    trigger.current?.focus({ preventScroll: true })
    toggle(false)
  }
  return <div ref={ref} className="model-picker" onKeyDown={e => {
    if (menu && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  }}>
    <button ref={trigger} aria-expanded={menu} aria-controls={menu ? id : undefined} title={t('chat.chooseModel')} onClick={() => settings.models.length ? toggle(!menu) : open('settings')}>
      <Cpu/><span title={settings.current}>{modelLabel(settings, settings.current) || t('chat.chooseModel')}</span><ChevronDown/></button>
    {present && <div id={id} className="popover model-list floating-surface" inert={!menu}>
      {settings.models.map(m => <button key={m.id} onClick={() => { configure({ ...settings, current: m.id }); close() }}>
        <Cpu/><span title={m.id}>{m.alias || m.id}{m.alias && <small>{m.id}</small>}</span>{m.id === settings.current && <Check className="accent"/>}</button>)}
      <button onClick={() => { close(); open('settings') }}><Settings2/>{t('chat.manageModels')}</button>
    </div>}
  </div>
}

function asImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|gif|webp)$/i.test(file.type) || file.size > 4 * 1024 * 1024)
    throw new Error(t('chat.imageFormat'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(t('chat.imageReadError')))
    reader.readAsDataURL(file)
  })
}

export function Chat() {
  const { project, stream, settings } = useWorkspace()
  const { draft, images, entries, usage } = project
  const input = useRef<HTMLTextAreaElement>(null)
  const attach = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const working = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [mode, setMode] = useState<CreationMode>(() => {
    try {
      const value = localStorage.getItem('pa.creationMode')
      if (value === 'quick' || value === 'studio') return value
    } catch { /* Session only. */ }
    return 'auto'
  })
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('pa.foldTools') !== 'false' } catch { return true }
  })
  const [groupExpansion, setGroupExpansion] = useState<Record<string, boolean>>({})
  const turns = useMemo(() => groupTurns(entries), [entries])
  function toggleTools() {
    if (compact) follow.current = false
    setCompact(!compact)
    setGroupExpansion({})
    try { localStorage.setItem('pa.foldTools', String(!compact)) } catch { /* Session only. */ }
  }
  const pending = !!draft.trim() || !!images.length
  const model = settings.models.find(m => m.id === settings.current)
  const summary = totals(usage)
  const last = usage.at(-1)
  useEffect(() => {
    const elem = scroll.current!
    if (!follow.current) return
    const toggle = working.current?.querySelector('.reasoning-toggle[aria-expanded="true"]')
    const top = toggle ? elem.scrollTop + toggle.getBoundingClientRect().top - elem.getBoundingClientRect().top : elem.scrollHeight
    elem.scrollTop = top
  }, [stream, entries, compact])
  useEffect(() => {
    const el = input.current!
    el.style.height = 'auto'
    if (draft) el.style.height = el.scrollHeight + 'px'
  }, [draft])
  useEffect(() => { follow.current = true; scroll.current!.scrollTop = scroll.current!.scrollHeight }, [project.id, project.chatId])
  function submit() {
    follow.current = true
    void send(mode)
  }
  async function add(files: File[]) {
    if (!model?.vision) {
      open('settings')
      flash(t('chat.enableVision'))
      return
    }
    if (files.length + images.length > 3) return flash(t('chat.imageLimit'))
    try {
      const data = await Promise.all(files.map(asImage))
      const current = currentProject()
      if (current.id !== project.id || current.chatId !== project.chatId) return
      if (current.images.length + data.length > 3) return flash(t('chat.imageLimit'))
      change({ images: current.images.concat(data) })
    }
    catch (e) { flash(message(e)) }
  }
  return <section className="panel chat">
    <header className="panel-head" data-drag>
      <GripVertical className="handle"/><MessageSquare className="accent"/><h2 className="chat-name">{entries.length ? chatTitle(currentChat(project)) : t('chat.title')}</h2>
      <span className="grow"/>
      <Icon title={compact ? t('chat.expandActions') : t('chat.collapseActions')} onClick={toggleTools}><ListCollapse/></Icon>
      <Icon title={t('chat.history')} onClick={() => open('history')}><History/></Icon>
      <Icon title={t('chat.new')} onClick={() => switchChat()}><Plus/></Icon>
      <span className="divider"/><DockButton/>
    </header>
    <div className="conversation" ref={scroll} onScroll={e => {
      const el = e.currentTarget
      follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 45
    }}>
      {!entries.length && <Welcome choose={draft => { change({ draft }); input.current?.focus() }}/>}
      {turns.map((turn, index) => {
        const live: Stream | undefined = index === turns.length - 1 ? stream : undefined
        const tail = turn.blocks.at(-1)
        const pendingReply = !!(live?.reasoning || live?.text.trim())
        const appendToTail = tail && 'actions' in tail && !pendingReply
        function tools(id: string, actions: Entry[], active?: string) {
          const expanded = groupExpansion[id] ?? !compact
          return <TurnActions key={id} actions={actions} active={active} expanded={expanded}
            toggle={() => {
              if (!expanded) follow.current = false
              setGroupExpansion(previous => ({ ...previous, [id]: !expanded }))
            }}/>
        }
        return <Fragment key={turn.id}>
          {turn.blocks.map(block => 'actions' in block
            ? tools(block.id, block.actions, appendToTail && block === tail ? live?.action : undefined)
            : <Row key={block.id} entry={block.entry} showName={block.showName} locale={language()}
                label={block.entry.model && modelLabel(settings, block.entry.model)}/>)}
          {live && <div className="working" ref={working}>
            <Reasoning text={live.reasoning} live/>
            {live.text && <div className="answer">{live.text}</div>}
            {!live.action && !live.text && live.reasoning === undefined &&
              <div className="event"><LoaderCircle aria-hidden="true" className="spin"/>{t('chat.thinking')}</div>}
            {live.code && <pre>{live.code.slice(-240)}</pre>}
          </div>}
          {/* Reserve the pending reply's position so expansion survives its commit. */}
          {live?.action && !appendToTail &&
            tools(turn.id + ':' + (turn.blocks.length + Number(pendingReply)), [], live.action)}
        </Fragment>
      })}
    </div>
    <div className="composer-wrap">
      {last && <button className="compact-usage" title={(summary.estimated ? '≈ ' : '') + t('chat.tokenCount', { count: number(summary.total) })} onClick={() => open('usage')}>{summary.estimated && '≈ '}{t('chat.tokenCount', { count: compactTokens(summary.total) })} <span>·</span> {t('chat.tokenSpeed', { speed: last.tokensPerSecond.toFixed(1) })}</button>}
      <div className="composer" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void add([...e.dataTransfer.files]) }}>
        {!!images.length && <div className="attachments">{images.map((url, i) => <div key={i}><img src={url} alt={t('chat.reference')}/>
          <Icon title={t('chat.removeImage')} onClick={() => change({ images: images.filter((_, n) => n !== i) })}><X/></Icon></div>)}</div>}
        <textarea rows={1} aria-label={t('chat.message')} ref={input} value={draft} placeholder={stream ? t('chat.interruptPlaceholder') : t('chat.placeholder')}
          onChange={e => change({ draft: e.target.value })}
          onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); void add([...e.clipboardData.files]) } }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); submit() }
            if (e.key === 'Escape' && stream) stop()
          }}/>
        <div className="composer-bar">
          <input ref={attach} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={e => {
            void add([...(e.target.files ?? [])]); e.target.value = ''
          }}/>
          <Icon title={t('chat.addImage')} onClick={() => {
            if (model?.vision) attach.current?.click()
            else { open('settings'); flash(t('chat.enableVision')) }
          }}><ImagePlus/></Icon>
          <span className="divider"/><ModelPicker/>
          <ModePicker value={mode} select={value => {
            setMode(value)
            try { localStorage.setItem('pa.creationMode', value) } catch { /* Session only. */ }
          }}/>
          <span className="grow"/>
          {stream && <Icon title={t('chat.stop')} className="stop" onClick={() => stop()}><Square fill="currentColor"/></Icon>}
          {(!stream || pending) && <Icon title={stream ? t('chat.interrupt') : t('chat.send')} className="submit" disabled={!pending} onClick={submit}><ArrowUp/></Icon>}
        </div>
      </div>
    </div>
  </section>
}
