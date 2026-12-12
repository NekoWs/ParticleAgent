// Explicit opt-in smoke test. Sends a creation task and a repair to the .env.local provider.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { launch } from './launch.mjs'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await launch()
try {
  const page = await browser.newPage({ locale:'zh-CN', viewport: { width:1280, height:800 } })
  page.setDefaultTimeout(20_000)
  await page.goto(server.resolvedUrls.local[0])
  await page.getByTitle('模型设置').click()
  const button = name => page.getByRole('button', { name, exact:true })
  await button('本机 .env.local').click()
  await button('获取模型').click()
  await page.getByText(/已获取 \d+ 个模型/).waitFor()
  const id = await page.locator('.model-id[aria-pressed=true]').getAttribute('title')
  assert.ok(id)
  await page.getByLabel(id + ' 的模型别名', {exact:true}).fill('实测模型')
  await button('保存设置').click()
  await page.getByTitle('新建对话').click()
  await page.getByText('等待粒子代码').waitFor()
  const frame = page.frames().find(f => f.url().endsWith('/viewer.html'))
  const initialTime = await frame.evaluate(() => performance.timeOrigin)
  const requests = []
  page.on('request', req => {
    if (req.url().endsWith('/chat/completions')) requests.push(req.postDataJSON())
  })
  // Only count visible text changes. Providers can omit reasoning entirely.
  const monitor = await page.locator('.conversation').evaluateHandle(chat => {
    let previous = ''
    let updates = 0
    const observer = new MutationObserver(() => {
      const box = chat.querySelector('.working .reasoning-text:not([hidden])')
      const current = box && !box.querySelector('.reasoning-wait') ? box.textContent : ''
      if (current && previous !== current) updates++
      previous = current
    })
    observer.observe(chat, { childList:true, characterData:true, subtree:true })
    return () => { observer.disconnect(); return updates }
  })
  await page.locator('textarea').fill('先用 skill 搜索圆环，再用 write 写一条简单蓝色粒子圆环的 compose，半径 2，持续 5 秒。预览通过后简短回复。')
  await page.locator('textarea').press('Enter')
  await page.locator('.working .reasoning-toggle').click()
  await page.locator('.working').waitFor({state:'hidden',timeout:150000})
  console.log('Visible live reasoning updates:', await monitor.evaluate(stop => stop()))
  await page.getByText('已提交修改', {exact:true}).waitFor()
  assert.ok(requests.length >= 2 && requests.every(value => value.model === id))
  assert.equal(await frame.evaluate(() => performance.timeOrigin),initialTime)
  assert.ok((await page.locator('.conversation').innerText()).includes('查阅特效技能'))
  assert.equal(await page.locator('.diagnostic').count(), 0)
  assert.ok((await page.locator('.answer-name').first().innerText()).includes('实测模型'))
  await button('代码').click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('pdraw particle compose test at ~ ~2 ~ { let g = ease_in_out(clamp(time.s, 0, 1)); draw curve vec3(g, sample.u, g) render points samples 64 { look { size 0.12; style soft_dot; } } life 100; }')
  await page.locator('.diagnostic').filter({ hasText: 'NaN' }).waitFor()
  const start = requests.length
  await button('让 Agent 修复').click()
  await page.getByText('已提交修改', {exact:true}).nth(1).waitFor({timeout:150000})
  const turns = requests.slice(start)
  const receipts = turns.map(r => r.messages.at(-1))
  assert.match(String(receipts[0].content), /NaN/)
  assert.ok(receipts.some(m => m.role === 'tool' && m.content.includes('let g = ease_in_out')))
  assert.ok(receipts.some(m => m.role === 'tool' && m.content.includes('逐 tick 校验')))
  assert.ok(turns.every(r => !r.tools.some(t => t.function.name === 'write')))
  assert.equal(await frame.evaluate(() => performance.timeOrigin),initialTime)
  assert.equal(await page.locator('.diagnostic').count(), 0)
  await page.getByText('64 粒子', {exact:true}).waitFor()
  console.log('Live read, targeted edit and tick validation passed in', turns.length, 'requests')
  await page.getByTitle('用量统计').click()
  console.log(await page.locator('.metrics').innerText(), requests.length + ' API calls')
} finally {
  await browser.close()
  await server.close()
}
