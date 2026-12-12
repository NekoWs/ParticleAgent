import { lazy, memo, Suspense, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Box, ChevronDown, CodeXml, Crosshair, Download, Grid2x2, Maximize, Minimize, Pause, Play, Repeat2, RotateCcw, Scan, StepBack, StepForward, View } from 'lucide-react'
import { viewer } from './bridge.ts'
import { Icon, number } from './ui.tsx'
import { change, download, send as sendPrompt, useWorkspace } from './workspace.ts'
import { timecode } from 'particle-viewer/src/ui/timeline.ts'

const Code = lazy(() => import('./Code.tsx'))
const { send } = viewer
function readPrefs() {
  try { return JSON.parse(localStorage.getItem('pa.playback') || '{}') } catch { return {} }
}

const Stage = memo(function Stage() {
  const state = useSyncExternalStore(viewer.subscribe, viewer.snapshot)
  const { project, stream } = useWorkspace()
  return <div className="stage">
    <iframe ref={viewer.attach} src="./viewer.html" title="ParticleViewer" allow="fullscreen" />
    <div className="hud">
      <span className="tag"><span className="dot"/>{state.mode === 'cpu' ? 'CPU' : '透视'}</span>
      <span>{number(state.count)} 粒子</span>
      <span>{state.fps} FPS</span>
    </div>
    {!state.mode ? <div className="stage-label">正在加载 ParticleViewer…</div> :
      !project.source.trim() && state.count === 0 && <div className="stage-label"><Box/>等待粒子代码</div>}
    {state.error ? <div className="diagnostic">
      <span>{state.error}</span>
      {!stream && !project.draft && !project.images.length && viewer.diagnostic(project.source) &&
        <button className="link" onClick={() => {
          change({ draft: '请修复当前编辑器报错，只修改出错的部分，保留原有特效设计并验证结果。' })
          void sendPrompt()
        }}>让 Agent 修复</button>}
    </div> : <div className="watermark">ParticleViewer</div>}
  </div>
})

function Playback({ loop, speed, toggle, rate }: { loop: boolean; speed: number; toggle(): void; rate(value: number): void }) {
  const { playing, tick, duration } = useSyncExternalStore(viewer.subscribe, viewer.snapshot)
  return <div className="transport">
    <Icon title="重新播放" disabled={!duration} onClick={() => send({ type: 'replay' })}><RotateCcw/></Icon>
    <Icon title="上一帧" className="step" disabled={!duration || tick <= 0} onClick={() => send({ type: 'seek', tick: Math.round(tick) - 1 })}><StepBack/></Icon>
    <Icon title={playing ? '暂停' : '播放'} className="play" disabled={!duration} onClick={() => send({ type: playing ? 'pause' : 'play' })}>{playing ? <Pause fill="currentColor"/> : <Play fill="currentColor"/>}</Icon>
    <Icon title="下一帧" className="step" disabled={!duration || tick >= duration} onClick={() => send({ type: 'seek', tick: Math.round(tick) + 1 })}><StepForward/></Icon>
    <time>{timecode(tick)}</time>
    <input type="range" aria-label="播放进度" min="0" max={duration || 1} step=".01" value={tick} disabled={!duration}
      style={{ '--progress': (duration ? tick / duration * 100 : 0) + '%' } as CSSProperties}
      onChange={e => send({ type: 'seek', tick: e.target.valueAsNumber })}/>
    <time className="end">{timecode(duration)}</time>
    <label className="speed">{speed}×<ChevronDown/><select title="播放速度" aria-label="播放速度" value={speed} onChange={e => rate(Number(e.target.value))}>
      {[0.25, 0.5, 0.75, 1, 1.5, 2].map(n => <option value={n} key={n}>{n}×</option>)}</select></label>
    <Icon title="循环播放" aria-pressed={loop} onClick={toggle}><Repeat2/></Icon>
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
      <button className="tab" aria-pressed={!code} onClick={() => showCode(false)}><Box/>实时预览</button>
      <button className="tab" aria-pressed={code} onClick={() => showCode(!code)}><CodeXml/>代码</button>
      <span className="grow"/>
      <Icon title="显示网格" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2x2/></Icon>
      <Icon title="适应画面" onClick={() => send({ type: 'fit' })}><Scan/></Icon>
      <Icon title="重置视角" onClick={() => send({ type: 'reset' })}><Crosshair/></Icon>
      <span className="divider"/>
      <Icon title="下载 .mcfunction" disabled={!project.source} onClick={download}><Download/></Icon>
      <Icon title={full ? '退出全屏' : '全屏'} onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen()
        else if (full) setFull(false)
        else if (panel.current?.requestFullscreen) void panel.current.requestFullscreen().catch(() => setFull(true))
        else setFull(true)
      }}>{full ? <Minimize/> : <Maximize/>}</Icon>
    </header>
    <Stage/>
    <Playback loop={loop} speed={speed} toggle={() => setLoop(!loop)} rate={rate}/>
    {code && <Suspense fallback={<div className="code-head"><View/>加载编辑器…</div>}><Code close={() => showCode(false)}/></Suspense>}
  </section>
}
