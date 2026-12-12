import { t, type MessageKey } from '../src/i18n.ts'
import type { IncomingMessage } from 'node:http'
import type { Connect, Plugin } from 'vite'
import { once } from 'node:events'

function isLocal(req: IncomingMessage) {
  const host = req.headers.host ?? ''
  const remote = req.socket.remoteAddress ?? ''
  const origin = req.headers.origin
  const site = req.headers['sec-fetch-site']
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)
    && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)
    && (!origin || origin === 'http://' + host || origin === 'https://' + host)
    && (!site || site === 'same-origin') && req.headers['x-particleagent'] === '1'
}

// Both destination and credentials come exclusively from the server's .env.local.
export function providerMiddleware(env: Record<string, string>): Connect.NextHandleFunction {
  const { API_BASE_URL: base, API_KEY: key, MODEL: model } = env
  return async (req, res, next) => {
    if (!req.url?.startsWith('/__local/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json')
    const locale = req.headers['x-particleagent-language'] === 'en' ? 'en' : 'zh-CN'
    const localText = (key: MessageKey) => t(key, {}, locale)
    function fail(status: number, message: string) {
      if (!res.headersSent) res.statusCode = status
      res.end(JSON.stringify({ error: { message } }))
    }
    if (!isLocal(req)) return fail(403, localText('local.only'))
    const route = req.method + ' ' + req.url
    if (route === 'GET /__local/profile') {
      res.end(JSON.stringify({ available: !!base, model: base ? model ?? '' : '' }))
      return
    }
    const chat = route === 'POST /__local/v1/chat/completions'
    if (!base || (!chat && route !== 'GET /__local/v1/models')) return fail(404, localText('local.notConfigured'))
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      const url = new URL(base)
      const prefix = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/, '')
      url.pathname = (prefix || '/v1') + (chat ? '/chat/completions' : '/models')
      const chunks: Buffer[] = []
      let size = 0
      if (chat) {
        for await (const chunk of req) {
          size += chunk.length
          if (size > 20 * 1024 * 1024) return fail(413, localText('local.tooLarge'))
          chunks.push(chunk)
        }
      }
      const upstream = await fetch(url, {
        method: req.method,
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
        body: chat ? Buffer.concat(chunks) : undefined,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)]),
        redirect: 'error',
      })
      const sse = upstream.headers.get('content-type')?.includes('text/event-stream')
      res.setHeader('Content-Type', sse ? 'text/event-stream' : 'application/json')
      res.statusCode = upstream.status
      if (!upstream.ok) {
        const text = (await upstream.text()).slice(0, 2048)
        res.end(key ? text.replaceAll(key, localText('api.hidden')) : text)
        return
      }
      if (upstream.body) {
        for await (const chunk of upstream.body) {
          if (!res.write(chunk)) await once(res, 'drain', { signal: controller.signal })
        }
      }
      res.end()
    } catch {
      if (res.headersSent) res.destroy()
      else if (!controller.signal.aborted) fail(502, localText('local.unavailable'))
    }
  }
}

export function localProvider(env: Record<string, string>): Plugin {
  const mount = (server: { middlewares: Connect.Server }) => {
    server.middlewares.use(providerMiddleware(env))
  }
  return { name: 'local-provider', configureServer: mount }
}
