import { createServer } from 'node:http'
import test from 'node:test'
import assert from 'node:assert/strict'
import { providerMiddleware } from '../server/provider.ts'

test('development relay accepts only same-site requests to the two fixed endpoints', async t => {
  const requests: string[] = []
  const server = createServer((req,res) => {
    requests.push(req.url + ' ' + req.headers.authorization)
    if (req.url?.endsWith('completions')) {
      res.writeHead(302, { Location: '/not-allowed' }).end()
    } else res.end('{"data":[]}')
  })
  async function listen(instance: typeof server) {
    await new Promise<void>(resolve => instance.listen(0, '127.0.0.1', resolve))
    t.after(() => { instance.closeAllConnections(); instance.close() })
    const address = instance.address()
    if (!address || typeof address === 'string') throw new Error()
    return 'http://127.0.0.1:' + address.port
  }
  const upstream = await listen(server)
  const middleware = providerMiddleware({ API_BASE_URL: upstream + '/fixed/v1', API_KEY: 'local-test', MODEL: 'mock' })
  const host = await listen(createServer((req,res) => middleware(req,res, () => res.writeHead(404).end())))
  const local = host + '/__local'
  const headers = { 'X-ParticleAgent': '1', Origin: host }
  assert.equal((await fetch(local + '/v1/models')).status, 403)
  assert.equal((await fetch(local + '/v1/models', {headers: {...headers, Origin: 'https://elsewhere.example'}})).status, 403)
  assert.equal((await fetch(local + '/v1/models?url=elsewhere', {headers})).status, 404)
  assert.equal((await fetch(local + '/v1/models', {headers, method:'POST'})).status, 404)
  assert.deepEqual(await (await fetch(local + '/profile',{headers})).json(), { available: true, model: 'mock' })
  assert.deepEqual(requests, [])
  assert.equal((await fetch(local + '/v1/models', {headers})).status, 200)
  assert.equal((await fetch(local + '/v1/chat/completions',{method:'POST', headers, body:'{}'})).status,502)
  assert.deepEqual(requests, ['/fixed/v1/models Bearer local-test', '/fixed/v1/chat/completions Bearer local-test'])
})
