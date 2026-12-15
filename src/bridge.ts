import { language, t } from './i18n.ts'
import type { Filmstrip, FilmstripOptions, SharedView, ViewerCommand, ViewerEvent } from './viewer-protocol.ts'
import type { OutputSize } from 'particle-viewer/src/ui/output-size.ts'

export type FrameState = Extract<ViewerEvent, { type: 'state' }>
type Receipt = Extract<ViewerEvent, { type: 'loaded' }>
type Reply = Receipt | Extract<ViewerEvent, { type: 'capture' | 'share' }>
const initial: FrameState = { type: 'state', id: 0, playing: false, tick: 0, duration: 0, fps: 0, count: 0, mode: '' }

export class ViewerBridge {
  private frame: HTMLIFrameElement | null = null
  private connected = false
  private sequence = 0
  private active: Extract<ViewerCommand, {type: 'load'}> = { type: 'load', source: '', reset: true, id: 0 }
  private failure?: string
  private state = initial
  private queue = new Map<number, (reply?: Reply) => void>()
  private listeners = new Set<() => void>()
  private options = { speed: 1, grid: true, loop: true }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  snapshot = () => this.state

  attach = (frame: HTMLIFrameElement | null) => {
    window.removeEventListener('message', this.receive)
    this.frame = frame
    this.connected = false
    if (frame) window.addEventListener('message', this.receive)
  }

  private receive = ({ data, origin, source }: MessageEvent<ViewerEvent>) => {
    if (!this.frame || source !== this.frame.contentWindow || origin !== location.origin || !data) return
    if (data.type === 'ready') {
      this.connected = true
      this.send({ type:'language', value:language() })
      this.send({ type: 'speed', value: this.options.speed })
      this.send({ type: 'grid', value: this.options.grid })
      this.send({ type: 'loop', value: this.options.loop })
      this.send(this.active)
    } else if (data.type === 'state') {
      if (data.id !== this.active.id) return
      this.state = data
      if (data.error) this.failure = data.error
      for (const fn of this.listeners) fn()
    } else if (data.type === 'loaded' || data.type === 'capture' || data.type === 'share') {
      if (data.type === 'loaded' && data.id === this.active.id) this.failure = data.error
      this.queue.get(data.id)?.(data)
    }
  }

  send = (command: ViewerCommand) => {
    if (command.type === 'load' && command.id !== this.active.id) {
      this.queue.get(this.active.id)?.()
      this.active = command
      this.failure = undefined
    }
    if (command.type === 'grid' || command.type === 'loop' || command.type === 'speed')
      this.options = { ...this.options, [command.type]: command.value }
    if (this.connected) this.frame?.contentWindow?.postMessage(command, location.origin)
  }

  show(source: string, reset = false, view?: SharedView) {
    this.send({ type: 'load', source, reset, id: ++this.sequence, camera: view?.camera, tick: view?.tick })
  }

  shareVersion(source: string) {
    if (this.connected && source === this.active.source && this.state.id === this.active.id && this.state.shareable)
      return this.active.id
  }

  get aspect() {
    return this.frame?.clientHeight ? this.frame.clientWidth / this.frame.clientHeight : 1
  }

  async share(version: number, size: OutputSize, visualCode: boolean, signal: AbortSignal) {
    if (version !== this.active.id) throw new Error(t('capture.stale'))
    const result = await this.request({ type: 'share', id: ++this.sequence, version, size, visualCode }, signal)
    signal.throwIfAborted()
    if (version !== this.active.id) throw new Error(t('capture.stale'))
    if (result?.type !== 'share' || !result.image) throw new Error(result?.error || t('capture.noImage'))
    return result.image
  }

  private request(command: ViewerCommand & {id: number}, signal?: AbortSignal) {
    signal?.throwIfAborted()
    return new Promise<Reply | undefined>(resolve => {
      const finish = (reply?: Reply) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        this.queue.delete(command.id)
        resolve(reply)
      }
      const cancel = () => {
        if (command.type === 'capture') this.send({ type:'cancelCapture', id:command.id })
        finish()
      }
      const timeout = command.type === 'capture' && command.frames ? 40_000 : command.type === 'load' ? 30_000 : 12_000
      const timer = setTimeout(cancel, timeout)
      signal?.addEventListener('abort', cancel, { once:true })
      this.queue.set(command.id, finish)
      this.send(command)
    })
  }

  diagnostic(source: string) {
    if (source !== this.active.source) return
    return this.failure || (this.state.id === this.active.id ? this.state.error : undefined)
  }

  async validate(source: string, reset: boolean, audit = false) {
    const id = ++this.sequence
    const result = await this.request({ type: 'load', source, reset, id, verify: true, ...(audit && { audit }) })
    if (id !== this.active.id) return { error: t('validation.cancelled'), duration: 0, count: 0 }
    if (result?.type === 'loaded' && (result.error || result.checked === Math.ceil(result.duration) + 1)) return result
    return { error: t('validation.incomplete'), duration: 0, count: 0 }
  }

  private async take(options: { timeline?: boolean } | FilmstripOptions, source: string, signal?: AbortSignal) {
    if (source !== this.active.source || this.diagnostic(source)) throw new Error(t('capture.read'))
    const version = this.active.id
    const result = await this.request({ type: 'capture', id: ++this.sequence, ...options }, signal)
    signal?.throwIfAborted()
    if (version !== this.active.id) throw new Error(t('capture.stale'))
    if (result?.type !== 'capture' || result.error) throw new Error(result?.error || t('capture.noImage'))
    return result
  }

  async capture(timeline = false, source = this.active.source) {
    const {image} = await this.take({timeline}, source)
    if (!image) throw new Error(t('capture.missing'))
    return image
  }

  async filmstrip(options: FilmstripOptions, source = this.active.source, signal?: AbortSignal): Promise<Filmstrip> {
    const {images, times, view, unitsPerPixel} = await this.take(options, source, signal)
    if (!images?.length || !times || times.length !== options.frames ||
        images.some(url => !url.startsWith('data:image/jpeg;base64,')) ||
        times.some((time, index) => !Number.isFinite(time) || time < 0 || (index && time < times[index - 1])))
      throw new Error(t('capture.incomplete'))
    return {images, times, ...(view ? {view} : {}), ...(unitsPerPixel ? {unitsPerPixel} : {})}
  }
}

export const viewer = new ViewerBridge()
