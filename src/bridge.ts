import type { ViewerCommand, ViewerEvent } from './viewer-protocol.ts'

export type FrameState = Extract<ViewerEvent, { type: 'state' }>
type Receipt = Extract<ViewerEvent, { type: 'loaded' }>
type Reply = Receipt | Extract<ViewerEvent, { type: 'capture' }>
const initial: FrameState = { type: 'state', playing: false, tick: 0, duration: 0, fps: 0, count: 0, mode: '' }

export class ViewerBridge {
  private frame: HTMLIFrameElement | null = null
  private connected = false
  private sequence = 0
  private source = ''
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
      this.send({ type: 'load', source: this.source, reset: true, id: this.sequence })
    } else if (data.type === 'state') {
      this.state = data
      for (const fn of this.listeners) fn()
    } else if (data.type === 'loaded' || data.type === 'capture') {
      this.queue.get(data.id)?.(data)
    }
  }

  send = (command: ViewerCommand) => {
    if (command.type === 'load') this.source = command.source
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
      const timer = setTimeout(finish, 12_000)
      this.queue.set(command.id, finish)
      this.send(command)
    })
  }

  async validate(source: string, reset: boolean) {
    const result = await this.request({ type: 'load', source, reset, id: ++this.sequence })
    if (result?.type === 'loaded') return result
    return { error: '预览未响应，请稍后再试', duration: 0, count: 0 }
  }

  async capture() {
    const result = await this.request({ type: 'capture', id: ++this.sequence })
    if (result?.type === 'capture' && result.image) return result.image
    throw new Error(result?.error || '当前画面不可用')
  }
}

export const viewer = new ViewerBridge()
