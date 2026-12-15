// Test the actual bundled grammar and simulation, without a sibling checkout or API.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { composeSyntax, circleSyntax, emitterSyntax } from '../src/design.ts'
import { parseSkill, skillArchive } from '../src/skill.ts'
import { checkTimeline, emptyOutputWarning } from '../src/validation.ts'

const server = await createServer({ configFile:false, server:{ middlewareMode:true, watch:null, hmr:false }, appType:'custom', logLevel:'error' })
try {
  const { parseCommand } = await server.ssrLoadModule('/node_modules/particle-viewer/src/command/parse.ts')
  const { createPreview } = await server.ssrLoadModule('/node_modules/particle-viewer/src/preview/create-preview.ts')
  const library = parseSkill(await readFile(skillArchive()))
  const files = library.filter(f => f.path.endsWith('.mcfunction'))
  const snippets = library.filter(f => f.path.endsWith('.md')).flatMap(doc =>
    Array.from(doc.content.matchAll(/^```mcfunction\r?\n([\s\S]*?)^```/gm), (match, i) => ({
      path: doc.path + '#' + (i + 1), content: match[1],
    })))
  assert.ok(snippets.length >= 4)
  for (const code of [composeSyntax, emitterSyntax, circleSyntax]) {
    const { command, issue } = parseCommand(code)
    assert.ifError(issue)
    const preview = createPreview(command)
    const result = await checkTimeline(preview, () => true, String)
    assert.ifError(result.error)
    assert.ok(result.count > 0 && !result.transparent)
  }
  const failed = []
  let checked = 0
  for (const file of [...files, ...snippets]) {
    try {
      const { command, issue } = parseCommand(file.content)
      if (issue) throw issue
      const simulation = createPreview(command)
      const result = await checkTimeline(simulation, () => true, String, undefined, undefined, undefined, true)
      checked += result.checked
      assert.ifError(result.error ?? emptyOutputWarning(command, simulation.duration, result.count, result.transparent))
      assert.equal(result.checked, Math.ceil(simulation.duration) + 1)
    } catch (error) {
      failed.push([file.path, String(error)])
    }
  }
  console.log('Skill examples:', files.length, 'guide snippets:', snippets.length, 'time points:', checked)
  assert.deepEqual(failed, [])
} finally {
  await server.close()
}
