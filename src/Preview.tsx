import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Box, Check, ChevronDown, CodeXml, Crosshair, Download, Grid2x2, Maximize, Minimize, Pause, Play, Repeat2, RotateCcw, Scan, Share2, StepBack, StepForward, View } from 'lucide-react'
import { t } from './i18n.ts'
import { viewer } from './bridge.ts'
import { Icon, number } from './ui.tsx'
import { change, download, importProjectFile, open, send as sendPrompt, useWorkspace } from './workspace.ts'
import { clipboardShareImage } from 'particle-viewer/src/ui/share-clipboard.ts'
import { timecode } from 'particle-viewer/src/ui/timeline.ts'
import { useExitPresence } from './presence.ts'

const Code = lazy(() => import('./Code.tsx'))
const { send } = viewer
function readPrefs() {
  try { return JSON.parse(localStorage.getItem('pa.playback') || '{}') } catch { return {} }
}

// The canvas has its own document. In the parent, leave chat attachments and text pastes alone.
function listenForImages(doc: Document) {
  function accepts(event: Event) {
    const dialog = document.querySelector('dialog[open]')
    if (dialog) return !!dialog.querySelector('.share-panel')
    return doc !== document || event.target === document.body || event.target === document ||
      (event.target instanceof Element && !!event.target.closest('.preview'))
  }
  function paste(event: ClipboardEvent) {
    if (!event.clipboardData || !accepts(event)) return
    const file = clipboardShareImage(event.clipboardData)
    if (!file) return
    event.preventDefault()
    event.stopPropagation()
    void importProjectFile(file, true)
  }
  function drag(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files') || !accepts(event)) return
    event.preventDefault()
    if (event.type !== 'drop') return
    event.stopPropagation()
    const files = event.dataTransfer.files
    void importProjectFile(files.length === 1 ? files[0] : undefined, true)
  }
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  doc.addEventListener('paste', paste, options)
  doc.addEventListener('dragover', drag, options)
  doc.addEventListener('drop', drag, options)
  return () => controller.abort()
}

const Stage = memo(function Stage() {
  const state = useSyncExternalStore(viewer.subscribe, viewer.snapshot)
  const { project, stream } = useWorkspace()
  useEffect(() => listenForImages(document), [])
  return <div className="stage">
    <iframe ref={viewer.attach} src="./viewer.html" title="ParticleViewer" allow="fullscreen"
      onLoad={event => listenForImages(event.currentTarget.contentDocument!)}/>
    <div className="hud">
      <span className="tag"><span className="dot"/>{state.mode === 'cpu' ? t('preview.cpu') : t('preview.perspective')}</span>
      <span>{state.count === 1 ? t('preview.one') : t('preview.count', {count:number(state.count)})}</span>
      <span>{t('preview.fps', {fps:state.fps})}</span>
    </div>
    {!state.mode ? <div className="stage-label">{t('preview.loading')}</div> :
      !project.source.trim() && state.count === 0 && <div className="stage-label"><Box/>{t('preview.empty')}</div>}
    {state.error ? <div className="diagnostic">
      <span>{state.error}</span>
      {!stream && !project.draft && !project.images.length && viewer.diagnostic(project.source) &&
        <button className="link" onClick={() => {
          change({ draft: t('preview.fixPrompt') })
          void sendPrompt()
        }}>{t('preview.fix')}</button>}
    </div> : <div className="watermark">ParticleViewer</div>}
  </div>
})

const playbackRates = [0.25, 0.5, 0.75, 1, 1.5, 2]

function PlaybackSpeed({ speed, rate }: { speed: number; rate(value: number): void }) {
  const [open, setOpen] = useState(false)
  const present = useExitPresence(open || undefined)
  const picker = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    if (!open) return
    const root = picker.current!
    const popup = menu.current!
    const panel = root.closest('.preview')!
    function locate() {
      const anchor = root.getBoundingClientRect()
      const bounds = panel.getBoundingClientRect()
      const above = anchor.top - Math.max(0, bounds.top) - 12
      const below = Math.min(window.innerHeight, bounds.bottom) - anchor.bottom - 12
      const opensAbove = above >= below
      const available = opensAbove ? above : below
      if (!anchor.width || available < 34) {
        setOpen(false)
        return
      }
      popup.dataset.above = String(opensAbove)
      popup.style.maxHeight = available + 'px'
    }
    const close = () => setOpen(false)
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) close()
    }

    locate()
    const selected = popup.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? popup.querySelector('button')
    selected?.focus({ preventScroll: true })
    selected?.scrollIntoView({ block: 'nearest' })
    const observer = new ResizeObserver(locate)
    observer.observe(panel)
    observer.observe(root)
    document.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', locate)
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', locate)
    }
  }, [open])

  function close() {
    trigger.current?.focus({ preventScroll: true })
    setOpen(false)
  }

  function menuKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    const offset = event.key === 'ArrowDown' ? 1 : -1
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + offset + items.length) % items.length
    items[next]?.focus()
  }

  return <div ref={picker} className="speed" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <button ref={trigger} className="speed-trigger" type="button" title={t('preview.speed')} aria-label={t('preview.speed')}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} onKeyDown={e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true) }
      }}>{speed}×<ChevronDown aria-hidden="true"/></button>
    {present && <div id={id} ref={menu} className="popover speed-menu floating-surface" role="menu" aria-label={t('preview.speed')}
      inert={!open} onKeyDown={menuKey}>
      {playbackRates.map(value => <button key={value} type="button" role="menuitemradio" aria-checked={speed === value} tabIndex={-1}
        onClick={() => { rate(value); close() }}><span>{value}×</span>{speed === value && <Check aria-hidden="true"/>}</button>)}
    </div>}
  </div>
}

function Playback({ loop, speed, toggle, rate }: { loop: boolean; speed: number; toggle(): void; rate(value: number): void }) {
  const { playing, tick, duration } = useSyncExternalStore(viewer.subscribe, viewer.snapshot)
  return <div className="transport">
    <Icon title={t('preview.replay')} disabled={!duration} onClick={() => send({ type: 'replay' })}><RotateCcw/></Icon>
    <Icon title={t('preview.previous')} className="step" disabled={!duration || tick <= 0} onClick={() => send({ type: 'seek', tick: Math.round(tick) - 1 })}><StepBack/></Icon>
    <Icon title={playing ? t('preview.pause') : t('preview.play')} className="play" disabled={!duration} onClick={() => send({ type: playing ? 'pause' : 'play' })}>{playing ? <Pause fill="currentColor"/> : <Play fill="currentColor"/>}</Icon>
    <Icon title={t('preview.next')} className="step" disabled={!duration || tick >= duration} onClick={() => send({ type: 'seek', tick: Math.round(tick) + 1 })}><StepForward/></Icon>
    <time>{timecode(tick)}</time>
    <input type="range" aria-label={t('preview.seek')} min="0" max={duration || 1} step=".01" value={tick} disabled={!duration}
      style={{ '--progress': (duration ? tick / duration * 100 : 0) + '%' } as CSSProperties}
      onChange={e => send({ type: 'seek', tick: e.target.valueAsNumber })}/>
    <time className="end">{timecode(duration)}</time>
    <PlaybackSpeed speed={speed} rate={rate}/>
    <Icon title={t('preview.loop')} aria-pressed={loop} onClick={toggle}><Repeat2/></Icon>
  </div>
}

export function Preview() {
  const [code, showCode] = useState<boolean>(() => !!readPrefs().code)
  const [grid, setGrid] = useState<boolean>(() => readPrefs().grid ?? true)
  const [loop, setLoop] = useState<boolean>(() => readPrefs().loop ?? true)
  const [speed, rate] = useState<number>(() => readPrefs().speed ?? 1)
  const [full, setFull] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const { project } = useWorkspace()
  useEffect(() => {
    send({ type: 'grid', value: grid })
    send({ type: 'loop', value: loop })
    send({ type: 'speed', value: speed })
    try { localStorage.setItem('pa.playback', JSON.stringify({ grid, loop, speed, code })) } catch { /* Session only. */ }
  }, [grid, loop, speed, code])
  useEffect(() => {
    const fullscreen = () => setFull(!!document.fullscreenElement)
    const exit = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false) }
    document.addEventListener('fullscreenchange', fullscreen)
    document.addEventListener('keydown', exit)
    return () => { document.removeEventListener('fullscreenchange', fullscreen); document.removeEventListener('keydown', exit) }
  }, [])
  return <section className={'panel preview' + (full ? ' expanded' : '')} ref={panel}>
    <header className="panel-head">
      <button className="tab" aria-pressed={!code} onClick={() => showCode(false)}><Box/>{t('preview.live')}</button>
      <button className="tab" aria-pressed={code} onClick={() => showCode(!code)}><CodeXml/>{t('preview.code')}</button>
      <span className="grow"/>
      <Icon title={t('preview.grid')} aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2x2/></Icon>
      <Icon title={t('preview.fit')} onClick={() => send({ type: 'fit' })}><Scan/></Icon>
      <Icon className="reset-camera" title={t('preview.reset')} onClick={() => send({ type: 'reset' })}><Crosshair/></Icon>
      <span className="divider"/>
      <Icon title={t('preview.share')} onClick={() => open('share')}><Share2/></Icon>
      <Icon title={t('preview.download')} disabled={!project.source} onClick={download}><Download/></Icon>
      <Icon title={full ? t('preview.exitFull') : t('preview.full')} onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen()
        else if (full) setFull(false)
        else if (panel.current?.requestFullscreen) void panel.current.requestFullscreen().catch(() => setFull(true))
        else setFull(true)
      }}>{full ? <Minimize/> : <Maximize/>}</Icon>
    </header>
    <Stage/>
    <Playback loop={loop} speed={speed} toggle={() => setLoop(!loop)} rate={rate}/>
    {code && <Suspense fallback={<div className="code-head"><View/>{t('editor.loading')}</div>}><Code close={() => showCode(false)}/></Suspense>}
  </section>
}
