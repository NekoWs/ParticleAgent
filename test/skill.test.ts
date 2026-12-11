import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { strFromU8, unzipSync } from "fflate"
import { loadSkill, lookupSkill, parseSkill } from "../src/skill.ts"

const asset = readFileSync(new URL("../assets/Design-Particle-VFX-v5.1.zip", import.meta.url))
const files = parseSkill(asset)

test("loads the examples and guides with their original text and matching previews", () => {
  assert.equal(files.length, 66)
  assert.equal(files.filter((file) => file.path.endsWith(".mcfunction")).length, 58)
  assert.equal(files.filter((file) => file.preview).length, 5)
  assert.ok(files.every((file) => !file.path.startsWith("Design-Particle-VFX/")))
  assert.ok(files.every((file) => /\p{Script=Han}/u.test(file.title) && /\p{Script=Han}/u.test(file.category)))

  const entries = unzipSync(asset)
  const showcase = files.find((file) => file.path === "examples/showcases/amber-seal.mcfunction")
  assert.ok(showcase)
  assert.equal(showcase.category, "完整演出")
  assert.equal(showcase.title, "琥珀敕印")
  assert.equal(showcase.content, strFromU8(entries[`Design-Particle-VFX/${showcase.path}`]))
  const preview = entries["Design-Particle-VFX/examples/showcases/previews/amber-seal.jpg"]
  assert.equal(showcase.preview, `data:image/jpeg;base64,${Buffer.from(preview).toString("base64")}`)
})

test("finds usable Chinese and English example commands", () => {
  const halo = lookupSkill(files, "光环")
  assert.match(halo, /^examples\/materials\/additive-core-and-halo\.mcfunction/)
  assert.match(halo, /pdraw particle compose additive_core_and_halo/)
  assert.match(halo, /life \d+;/)
  assert.match(lookupSkill(files, "制作旋转光环"), /pdraw particle compose counter_rotating_rings/)
  assert.match(lookupSkill(files, "发射器"), /pdraw particle emitter lib_seed_orbit/)
  assert.match(lookupSkill(files, "cascade unravel"), /pdraw particle compose exit_cascade_unravel/)
  assert.match(lookupSkill(files, "draw grid"), /draw grid from /)
})

test("provides the matching syntax excerpt when asked for syntax", () => {
  const result = lookupSkill(files, "发射器语法")
  assert.match(result, /^references\/syntax-and-dsl\.md/)
  assert.match(result, /pdraw particle emitter <名称> at <坐标>/)
  assert.match(result, /state \{/)
  assert.ok(result.length <= 2000)
  const trail = lookupSkill(files, "trail profile")
  assert.match(trail, /^references\/syntax-and-dsl\.md/)
  assert.match(trail, /trail_profile open/)
})

test("reads a file by exact path and paginates without skipping or duplicating lines", () => {
  const path = "examples/showcases/astral-enchant-sanctuary.mcfunction"
  const file = files.find((entry) => entry.path === path)
  assert.ok(file)
  const original = file.content.replace(/\r?\n$/, "").split(/\r?\n/)
  const recovered: string[] = []
  let start = 1
  for (;;) {
    const result = lookupSkill(files, path, start)
    assert.ok(result.length <= 2000)
    assert.ok(result.startsWith(`${path} · ${file.title} · 第 ${start}/${original.length} 行\n`))
    const next = result.match(/\n\n继续读取 .*，start=(\d+)。$/)
    const end = next?.index ?? result.length
    recovered.push(...result.slice(result.indexOf("\n") + 1, end).split("\n"))
    if (!next) break
    const nextStart = Number(next[1])
    assert.ok(nextStart > start)
    start = nextStart
  }
  assert.deepEqual(recovered, original)
})

test("lists known directories and handles missing paths, queries, and invalid start lines", () => {
  assert.match(lookupSkill(files, ""), /examples\//)
  assert.match(lookupSkill(files, "examples/emitters/"), /stream-age-fountain\.mcfunction/)
  assert.match(lookupSkill(files, "examples/geometry/missing.mcfunction"), /找不到/)
  assert.match(lookupSkill(files, "zyxwvuqplm"), /没找到/)
  for (const start of [-1, 0, 1.5, 10000, Infinity]) {
    assert.match(lookupSkill(files, "SKILL.md", start), /起始行应为/)
  }
})

test("fetches lazily, shares an in-flight load, and allows retry after an HTTP failure", async (t) => {
  let requests = 0
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.match(url.pathname, /\/assets\/Design-Particle-VFX-v5\.1\.zip$/)
    requests++
    if (requests === 1) return new Response(null, { status: 503 })
    return new Response(new Uint8Array(asset))
  })
  assert.equal(requests, 0)
  await assert.rejects(loadSkill(), /503/)
  const pending = loadSkill()
  assert.equal(loadSkill(), pending)
  assert.equal((await pending).length, files.length)
  assert.equal(loadSkill(), pending)
  assert.equal(requests, 2)
})
