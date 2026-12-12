import type { ViewerCommand, ViewerEvent } from './viewer-protocol.ts'

export type FrameState = Extract<ViewerEvent, { type: 'state' }>
type Receipt = Extract<ViewerEvent, { type: 'loaded' }>
type Reply = Receipt | Extract<ViewerEvent, { type: 'capture' }>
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
      this.send({ type: 'speed', value: this.options.speed })
      this.send({ type: 'grid', value: this.options.grid })
      this.send({ type: 'loop', value: this.options.loop })
      this.send(this.active)
    } else if (data.type === 'state') {
      if (data.id !== this.active.id) return
      this.state = data
      for (const fn of this.listeners) fn()
    } else if (data.type === 'loaded' || data.type === 'capture') {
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

  show(source: string, reset = false) {
    this.send({ type: 'load', source, reset, id: ++this.sequence })
  }

  private request(command: ViewerCommand & {id: number}) {
    return new Promise<Reply | undefined>(resolve => {
      const finish = (reply?: Reply) => {
        clearTimeout(timer)
        this.queue.delete(command.id)
        resolve(reply)
      }
      const timer = setTimeout(finish, command.type === 'load' ? 30_000 : 12_000)
      this.queue.set(command.id, finish)
      this.send(command)
    })
  }

  diagnostic(source: string) {
    if (source !== this.active.source) return
    return this.failure || (this.state.id === this.active.id ? this.state.error : undefined)
  }

  async validate(source: string, reset: boolean) {
    const id = ++this.sequence
    const result = await this.request({ type: 'load', source, reset, id, verify: true })
    if (id !== this.active.id) return { error: '代码已更新，校验取消', duration: 0, count: 0 }
    if (result?.type === 'loaded' && (result.error || result.checked === Math.ceil(result.duration) + 1)) return result
    return { error: '未收到完整校验结果，请重新校验', duration: 0, count: 0 }
  }

  async capture() {
    const result = await this.request({ type: 'capture', id: ++this.sequence })
    if (result?.type === 'capture' && result.image) return result.image
    throw new Error(result?.error || '当前画面不可用')
  }
}

export const viewer = new ViewerBridge()
