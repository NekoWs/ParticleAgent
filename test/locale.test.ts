import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { catalog, language, projectTitle, setLanguage, t, translateLabel, type MessageKey } from '../src/i18n.ts'
import { exampleNotes } from '../src/locales/examples.ts'
import { parseSkill, lookupToolHint, skillArchive } from '../src/skill.ts'
import { initialMessages, modelTools } from '../src/agent.ts'
import { defaultModel } from '../src/types.ts'
import { readPage } from '../src/patch.ts'
import { checkTimeline } from '../src/validation.ts'

const archive = readFileSync(skillArchive())
const han = /\p{Script=Han}/u
const slots = (text: string) => Array.from(text.matchAll(/\{(\w+)\}/g), m => m[1]).sort()

test('all keys have two translations and matching interpolation slots', () => {
  for (const [key, pair] of Object.entries(catalog)) {
    assert.equal(pair.length, 2, key)
    const [zh, en] = pair
    assert.ok(zh.trim() && en.trim(), key)
    assert.deepEqual(slots(zh), slots(en), key)
    if (key !== 'app.chinese') assert.doesNotMatch(en, han, key)
  }
  const argument = '$&{title}中文'
  assert.equal(t('dialogs.imported', { name:argument }, 'en'), 'Imported ' + argument)
})

test('all skill readings and all translated annotations are available without changing commands', () => {
  const zh = parseSkill(archive)
  const docs = zh.filter(f => f.path.endsWith('.md'))
  assert.equal(docs.length,9)
  const readings = Object.fromEntries(docs.map(f => [
    f.path, readFileSync(new URL('../src/locales/skill-docs/' + f.path, import.meta.url),'utf8'),
  ]))
  const index = 'examples/README.md'
  const examples = new Set(zh.filter(f => f.path.endsWith('.mcfunction')).map(f => f.path))
  for (const text of [zh.find(f => f.path === index)!.content, readings[index]]) {
    const linked = new Set(Array.from(text.matchAll(/\]\(([^)]+\.mcfunction)\)/g), m => 'examples/' + m[1]))
    assert.deepEqual(linked, examples)
  }
  const cached = parseSkill(archive, readings)
  const originals = zh.map(f => f.content)
  const commands = (text:string) => text.split(/\r?\n/).filter(line => !line.trimStart().startsWith('#'))
  const paths = new Set<string>()
  setLanguage('en',false)
  try {
    for (const [index,file] of cached.entries()) {
      const original = originals[index]
      assert.doesNotMatch(file.title + file.category + file.content, han, file.path)
      if (file.path.endsWith('.mcfunction')) {
        const id = file.path.split('/').at(-1)!.split('.')[0]
        paths.add(id)
        const notes = original.split(/\r?\n/).filter(line => han.test(line))
        assert.equal(exampleNotes[id].length,notes.length,file.path)
        assert.deepEqual(commands(file.content),commands(original),file.path)
      } else {
        const headings = (source:string) => Array.from(source.replace(/```[\s\S]*?```/g, "").matchAll(/^(#+)\s/gm),m => m[1])
        assert.deepEqual(headings(file.content),headings(original),file.path)
        const blocks = (source:string) => Array.from(source.matchAll(/^```mcfunction\r?\n([\s\S]*?)^```/gm), m => commands(m[1]))
        assert.deepEqual(blocks(file.content),blocks(original),file.path)
      }
    }
    assert.deepEqual(paths, new Set(Object.keys(exampleNotes)))
    assert.equal(paths.size,59)
    assert.doesNotMatch(lookupToolHint(cached,'ease_in_out'), han)
    assert.doesNotMatch(lookupToolHint(cached,'SKILL.md'), han)
    assert.match(lookupToolHint(cached,'max_gap syntax'), /tick zero/)
    assert.match(lookupToolHint(cached,'grid sample limit'), /1,048,576 candidates/)
    assert.match(lookupToolHint(cached,'adaptive sampling example'), /Aurora ribbons[\s\S]*life 120;/)
    assert.match(lookupToolHint(cached,'color shape'), /soft_dot/)
  } finally { setLanguage('zh-CN',false) }
  assert.deepEqual(cached.map(f => f.content),originals)
})

test('translated labels and stored action summaries round-trip, custom names remain literal', () => {
  const summary = t('agent.passedDetail', {
    summary:t('agent.editSummary',{count:1}), checked:102, peak:t('agent.particlePeak',{count:72}),
  })
  const keys: MessageKey[] = ['agent.actionRead','agent.actionEdit','status.failed','project.draft','status.draft']
  const labels = keys.map(key=>t(key))
  setLanguage('en',false)
  let english
  try {
    assert.deepEqual(labels.map(translateLabel),keys.map(key=>t(key)))
    english = translateLabel(summary)
    assert.equal(english,'Preview passed · Edits: 1 · Time points checked: 102 · Peak particles: 72')
    assert.equal(translateLabel('恢复 · 手动编辑'),'Restored · Manual edit')
    assert.equal(translateLabel('导入 只读.mcfunction'),'Imported 只读.mcfunction')
    assert.equal(projectTitle({ title:'语言', titleKind:'custom' }),'语言')
    assert.equal(projectTitle({ title:'新对话' }),'New project')
    assert.equal(translateLabel('第 7 行 ease_in_out(a, b, t) 需要 3 个参数'),'Line 7: ease_in_out(a, b, t) requires 3 arguments')
  } finally { setLanguage('zh-CN',false) }
  assert.equal(translateLabel(english),summary)
})

test('agent metadata, read errors, tools and validation use the selected language', async () => {
  const user = {id:'1',role:'user' as const,text:'Keep 这段原文 unchanged'}
  const model = defaultModel('test')
  setLanguage('en',false)
  try {
    const tools = modelTools(true,true,true,true)
    assert.doesNotMatch(JSON.stringify(tools),han)
    const messages = initialMessages([],user,'example',model,tools)
    assert.doesNotMatch(String(messages[0].content),han)
    assert.ok(String(messages[1].content).endsWith(user.text))
    assert.throws(()=>readPage('a',2), (error: Error) => !han.test(error.message))
    const result = await checkTimeline({duration:1, frame(){throw new Error()}},()=>true,String,undefined,0)
    assert.equal(result.timedOut,true)
    assert.match(result.error!,/timed out/)
  } finally { setLanguage('zh-CN',false) }
  assert.equal(language(),'zh-CN')
  assert.match(JSON.stringify(modelTools(true,true,true,true)),han)
})
