// Explicit opt-in smoke test. This sends one real task to the .env.local provider.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { launch } from './launch.mjs'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width:1280, height:800 } })
  page.setDefaultTimeout(20_000)
  await page.goto(server.resolvedUrls.local[0])
  await page.getByTitle('模型设置').click()
  const button = name => page.getByRole('button', { name, exact:true })
  await button('本机 .env.local').click()
  await button('获取模型').click()
  await page.getByText(/已获取 \d+ 个模型/).waitFor()
  const id = await page.getByLabel('当前模型').inputValue()
  assert.ok(id)
  await page.getByLabel('模型别名').fill('实测模型')
  await button('保存设置').click()
  await page.getByTitle('新建对话').click()
  await page.getByText('等待粒子代码').waitFor()
  const frame = page.frames().find(f => f.url().endsWith('/viewer.html'))
  const initialTime = await frame.evaluate(() => performance.timeOrigin)
  const requests = []
  page.on('request', req => {
    if (req.url().endsWith('/chat/completions')) requests.push(req.postDataJSON().model)
  })
  await page.locator('textarea').fill('先用 skill 搜索圆环，再用 write 写一条简单蓝色粒子圆环的 compose，半径 2，持续 5 秒。预览通过后简短回复。')
  await page.locator('textarea').press('Enter')
  await page.locator('.working').waitFor({state:'hidden',timeout:150000})
  await page.getByText('已提交修改', {exact:true}).waitFor()
  assert.ok(requests.length >= 2 && requests.every(value => value === id))
  assert.equal(await frame.evaluate(() => performance.timeOrigin),initialTime)
  assert.ok((await page.locator('.conversation').innerText()).includes('查阅特效技能'))
  assert.equal(await page.locator('.diagnostic').count(), 0)
  assert.ok((await page.locator('.answer-name').first().innerText()).includes('实测模型'))
  await page.getByTitle('用量统计').click()
  console.log(await page.locator('.metrics').innerText(), requests.length + ' API calls')
} finally {
  await browser.close()
  await server.close()
}
