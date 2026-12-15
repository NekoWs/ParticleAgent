// Exercise PV in the actual workspace. No API requests or live browser profile.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { launch } from './launch.mjs'

const code = 'pdraw particle compose rise at ~ ~ ~ { draw curve vec3(sample.u,12*smoothstep(0,1,time.s),0) render points samples 80 { look { size 0.1; } } life 60; }'
const server = await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0,watch:null,hmr:false}})
await server.listen()
const browser = await launch()
try {
  const context = await browser.newContext({locale:'zh-CN',viewport:{width:1280,height:850}})
  const page = await context.newPage()
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto(server.resolvedUrls.local[0])
  await page.getByText('6,720 粒子',{exact:true}).waitFor()
  const pose = () => page.evaluate(async () => {
    const {viewer} = await import('/src/bridge.ts')
    const {view} = await viewer.filmstrip({frames:1,start:1,end:1})
    return view.split(',').map(Number).slice(2)
  })
  const validate = async (source, reset) => {
    const result = await page.evaluate(async ({source,reset}) =>
      (await import('/src/bridge.ts')).viewer.validate(source,reset,true), {source,reset})
    assert.ifError(result.error)
  }
  await validate(code,true)
  const initial = await pose()
  assert.ok(Math.abs(initial[4]-6) < .1, 'center the entire vertical trajectory')
  await validate(code.replace('12*','18*'),false)
  assert.ok(Math.abs((await pose())[4]-9) < .1, 'track an unowned camera through edits')
  await page.evaluate(async()=> (await import('/src/bridge.ts')).viewer.send({type:'reset'}))
  const manual = await pose()
  await validate(code,false)
  assert.deepEqual(await pose(),manual,'respect manual navigation on the next edit')
  await validate('pdraw camera look 5 3 10 0 2 0 40 0\n'+code,true)
  assert.equal((await pose())[4],2,'respect an explicit camera')
  const id = await page.evaluate(async source=>{
    const w = await import('/src/workspace.ts')
    await w.switchProject()
    w.change({source})
    w.checkpoint((await import('/src/i18n.ts')).t('project.edit'))
    return w.currentProject().id
  },code)
  await page.evaluate(async id=>{
    const w = await import('/src/workspace.ts')
    const {readProject} = await import('/src/storage.ts')
    const until = performance.now() + 6000
    while ((await readProject(id))?.versions.length !== 2) {
      if (performance.now() > until) throw new Error('Project was not saved')
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    await w.switchProject()
    await w.switchProject(id)
  },id)
  const centered = async () => {
    await page.evaluate(async source => {
      const {viewer} = await import('/src/bridge.ts')
      const until = performance.now() + 12000
      while (!viewer.shareVersion(source) || viewer.snapshot().count !== 80) {
        if (performance.now() > until) throw new Error('Restored scene did not load')
        await new Promise(resolve => setTimeout(resolve, 30))
      }
    },code)
    for (let i = 0; i < 6; i++) if (Math.abs((await pose())[4]-6) < .1) return
    assert.fail('Full trajectory lost after reopening')
  }
  await centered()
  await page.reload()
  await centered()
  console.log('Verified motion framing, edits, manual and scripted cameras, project switch and reload')
  await page.locator('textarea').fill('删除测试')
  await page.getByText('已保存',{exact:true}).waitFor()
  const stale = await context.newPage()
  await stale.goto(server.resolvedUrls.local[0])
  await stale.locator('textarea').waitFor()
  assert.equal(await stale.locator('textarea').inputValue(),'删除测试')
  const staleSave = () => stale.evaluate(async () => {
    const db = await import('/src/storage.ts')
    const w = await import('/src/workspace.ts')
    return db.saveProject(w.currentProject()).then(()=>true,()=>false)
  })
  const remove = async (menu,title) => {
    await page.getByTitle(menu).click()
    await page.getByTitle(title).first().click()
    await page.getByRole('button',{name:'确认删除'}).click()
    await page.locator('.delete-prompt').waitFor({state:'detached'})
    await page.getByText('已保存',{exact:true}).waitFor()
  }
  await remove('历史对话','删除对话')
  assert.equal(await staleSave(),false)
  await page.reload()
  await centered()
  assert.equal(await page.locator('textarea').inputValue(),'')
  await remove('工作区菜单','删除项目')
  assert.equal(await staleSave(),false)
  await page.reload()
  await page.getByText('等待粒子代码',{exact:true}).waitFor()
  await remove('工作区菜单','删除项目')
  await page.reload()
  await page.getByText('6,720 粒子',{exact:true}).waitFor()
  await remove('工作区菜单','删除项目')
  await page.reload()
  await page.getByText('等待粒子代码',{exact:true}).waitFor()
  assert.equal(await page.evaluate(async () => {
    const db = await import('/src/storage.ts')
    const list = await db.listProjects()
    return list.length === 1 && list[0].id === await db.activeProject() && !!await db.readProject(list[0].id)
  }),true)
  console.log('Verified deletion, stale writes, last project fallback and persisted index')
} finally {
  await browser.close()
  await server.close()
}
