// Explicit opt-in only. Uses the local Vite connection and fresh browser storage.
// No API key, reasoning text, message history or raw responses in the report.
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { launch } from './launch.mjs'

const root = resolve(process.argv[2] || '.')
const runName = process.argv[3] || 'benchmark'
if (!/^[a-zA-Z0-9_-]+$/.test(runName)) throw new Error('Invalid run name')
const output = resolve('test-results', runName)
const filter = new Set(process.argv.slice(4))
const orbit = (await readFile('src/orbit.mcfunction','utf8')).replaceAll('\r','')
const circle = (name, samples = 96) => 'pdraw particle compose ' + name + ' at ~ ~2 ~ { draw circle plane xz radius (2) render points samples ' + samples + ' { look { color = rgb(0.2,0.7,1); style soft_dot; size 0.12; glow additive; } } life 100; }'
const layers = Array.from({length:32}, (_, i) => circle('halo_' + (i+1))).join('\n')
const invalid = 'pdraw particle compose gather at ~ ~2 ~ {\n  let p = clamp(time.s / 5, 0, 1)\n  let g = ease_in_out(p)\n  draw curve vec3(g, sample.u, g) render points samples 64 { look { size 0.12; style soft_dot; } }\n  life 100\n}'
const openBrief = process.env.PARTICLE_BRIEF || '使用 design-particle-vfx 做一个流畅炫酷的特效'
const tasks = [
  ['starter', orbit, openBrief, s => !!s.trim() && !s.endsWith(orbit)],
  ['studio', '', openBrief, s => !!s.trim()],
  ['small', orbit, '只把 samples 280 改成 128、size 0.082 改成 0.10，其余字符保持原样。', s =>
    s === orbit.replace('samples 280','samples 128').replace('size 0.082','size 0.10')],
  ['repair', invalid, '修复当前报错，只改出错的函数调用，保留原有的缓动和其他参数。', s =>
    s.replace(/ease_in_out\([^()]+\)/, 'ease_in_out(p)') === invalid && s !== invalid],
  ['long', layers, '只把 halo_29 这一层的采样数改成 144。其他内容保持原样。', s => s === layers.replace(circle('halo_29'),circle('halo_29',144))],
  ['ring', '', '做一个蓝色水平圆环，半径 2，96 个采样点，持续 5 秒。', s => /samples\s+96\b/.test(s) && /life\s+100\b/.test(s)],
  ['helix', '', '生成两股交织上升的蓝紫色双螺旋星轨，点缀少量流星，循环播放。', s => /time\.|age|rotate|drift|speed/.test(s)],
  ['burst', orbit, '把这个粒子特效聚成球形并爆炸，9 秒循环。', s => s !== orbit && /life\s+180\b/.test(s)],
  ['reference', '', '请查技能，简短回答 ease_in_out 的参数个数、含义和一个示例。不用改代码。', (s, answer) =>
    !s && /ease_in_out\([^()]*,[^()]*,/.test(answer)],
  ['sculpture', '', '设计一场有立体纵深的「潮汐之花」绽放特效。主轮廓要能辨认，材质和运动自由发挥，持续 6 秒。', s => /life\s+120\b/.test(s)],
  ['vanilla', '', '做一个低调的 Minecraft 原版质感篝火青烟，少量、轻缓地飘散，不自发光。', s => s.includes('glow none') && s.includes('texture particle:minecraft:')],
]
await mkdir(output,{recursive:true})
const server = await createServer({root, configFile:resolve('vite.config.ts'), logLevel:'error',
  cacheDir:resolve(output,'vite'), server:{ host:'127.0.0.1',port:0, watch:null, hmr:false, fs:{allow:[process.cwd()]} }})
await server.listen()
const browser = await launch()
const results = []
try {
  const page = await browser.newPage({locale:'zh-CN',viewport:{width:1280,height:850}})
  const errors = []
  page.on('pageerror', error => errors.push(error.message.slice(0,120)))
  await page.goto(server.resolvedUrls.local[0])
  await page.getByText('6,720 粒子',{exact:true}).waitFor()
  const model = await page.evaluate(async () => (await import('/src/workspace.ts')).localModel)
  if (!model) throw new Error('请在本机配置 .env.local 的 MODEL 和 API 地址。')
  console.log('Model:',model)
  let requests = []
  page.on('request', req => {
    if (!req.url().endsWith('/chat/completions')) return
    const body = req.postDataJSON()
    const receipt = body.messages.at(-1)
    if (requests.length % 10 === 0) console.log('Request', requests.length + 1,
      'available tools', body.tools?.map(tool => tool.function.name).join(',') ?? 'none')
    requests.push({effort:body.reasoning_effort,tool:receipt.role === 'tool' ? body.messages.findLast(m => m.role === 'assistant')?.tool_calls?.map(c=>c.function.name).join('+') : '-',
      chars: JSON.stringify(body.messages).length, resultChars:receipt.content?.length })
  })
  for (const [name, source, prompt, accepts] of tasks) {
    const creative = ['starter','studio','sculpture'].includes(name)
    if (!filter.size && (creative || name === 'vanilla')) continue
    if (filter.size && !filter.has(name)) continue
    requests = []
    if (name !== 'starter') await page.evaluate(async code => {
      const w = await import('/src/workspace.ts')
      await w.switchProject()
      if (code) w.replaceSource(code,'测试样本')
    }, source)
    if (name === 'repair') await page.locator('.diagnostic').waitFor()
    else await page.locator('.diagnostic').waitFor({state:'hidden'})
    const start = Date.now()
    const summary = await page.evaluate(async ({question, creative}) => {
      const w = await import('/src/workspace.ts')
      w.change({draft:question})
      const timer = setTimeout(() => w.stop(), creative ? 1800000 : 100000)
      try { await w.send(creative ? 'auto' : 'quick') } finally { clearTimeout(timer) }
      const {entries,usage,source} = w.currentProject()
      const sum = k => Math.round(usage.reduce((n,x)=> n+x[k],0))
      return {source, answer:entries.findLast(e=>e.role==='assistant')?.text || '',
        drafts:w.currentProject().versions.filter(v=>v.title==='Agent 草稿').map(v=>v.source),
        tools:entries.filter(e=>e.role==='action'||e.role==='error'||e.role==='warning').map(e=>[e.text,e.detail?.slice(0,140)]),
        errors:entries.filter(e=>e.role==='error').length,
        committed:entries.at(-1)?.text === '已提交修改',
        calls:usage.length,input:sum('input'),output:sum('output'),cached:sum('cached'),cacheReported:usage.filter(u=>u.cacheReported).length,estimated:usage.some(u=>u.estimated),apiMs:sum('durationMs')}
    },{question:prompt,creative})
    const {source:final,answer,drafts,...stats} = summary
    const elapsed = Date.now()-start
    const pass = !errors.length && (name==='reference' ? !stats.committed : stats.committed) && accepts(final,answer)
    const result = {name,pass,...stats,tokens:stats.input+stats.output,elapsed,requests,uiErrors:errors.splice(0)}
    console.log(name,pass?'PASS':'FAIL',stats.calls, result.tokens, elapsed, 'errors', stats.errors)
    if (final) await writeFile(resolve(output,name+'.mcfunction'),final)
    for (const [index, source] of drafts.entries()) await writeFile(resolve(output,name+'.draft-'+index+'.mcfunction'),source)
    if (creative && stats.committed && final) {
      const pages = await page.evaluate(async source => {
        const { viewer } = await import('/src/bridge.ts')
        return (await viewer.filmstrip({frames:12},source)).images
      },final)
      for (const [i,data] of pages.entries())
        await writeFile(resolve(output,name+'.page-'+(i+1)+'.jpg'),Buffer.from(data.split(',')[1],'base64'))
    }
    results.push(result)
    await writeFile(resolve(output,'summary.json'),JSON.stringify({model,results},null,2))
  }
  const sum = k=>results.reduce((n,r)=>n+r[k],0)
  console.log('Cached input', sum('cached'), '/', sum('input'), 'reported on', sum('cacheReported'), 'requests')
  console.log('Passed', results.filter(r=>r.pass).length, '/',results.length, 'calls',sum('calls'),'tokens',sum('tokens'),'ms',sum('elapsed'))
} finally {
  await browser.close()
  await server.close()
}
