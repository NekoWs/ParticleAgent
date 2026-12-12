import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { strFromU8, unzipSync } from "fflate"
import { formulaHelp } from "../src/formula-help.ts"
import { loadSkill, lookupSkill, lookupToolHint, parseSkill, skillArchive, skillVersion } from "../src/skill.ts"

const asset = readFileSync(skillArchive())
const files = parseSkill(asset)

test("loads the examples and guides with their original text and matching previews", () => {
  assert.equal(files.length, 67)
  assert.equal(files.filter((file) => file.path.endsWith(".mcfunction")).length, 59)
  assert.equal(files.filter((file) => file.preview).length, 6)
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

test("keeps the published guide, sampling hints and executable example in sync", () => {
  const guide = lookupSkill(files, "SKILL.md")
  assert.ok(guide.includes("Design-Particle-VFX v" + skillVersion))
  assert.match(guide, /1\.0\.36-ALPHA/)
  for (const query of ["max_gap syntax", "曲线自适应采样"]) {
    const hint = lookupToolHint(files, query)
    assert.match(hint, /第 0 刻/)
    assert.match(hint, /sample\.u/)
    assert.match(hint, /adaptive-aurora\.mcfunction/)
  }
  assert.match(lookupToolHint(files, "网格点数上限"), /where 前最多 1,048,576/)
  assert.match(lookupToolHint(files, "max_gap ribbon budget"), /65,536/)
  for (const query of ["max_gap example", "自适应采样示例", "hsv example", "bezier example"]) {
    const result = lookupToolHint(files, query)
    assert.match(result, /^examples\/sampling\/adaptive-aurora\.mcfunction/)
    assert.match(result, /draw curve bezier\(.+\) render ribbon max_gap/)
    assert.match(result, /color = hsv\(/)
    assert.match(result, /scale = .*\n[\s\S]*life 120;/)
    assert.ok(result.length <= 2000)
  }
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

test("finds command declarations and neighboring variables for multi-topic syntax searches", () => {
  for (const query of ["repeat sample time", "repeat sample 时间", "compose repeat sample time"]) {
    const result = lookupSkill(files, query)
    assert.match(result, /^references\/syntax-and-dsl\.md/)
    assert.match(result, /repeat <N> as/)
    assert.match(result, /sample\.index/)
    assert.match(result, /time\.s/)
    assert.ok(result.length <= 2000)
  }
  assert.match(lookupSkill(files, "repeat syntax"), /repeat <N> as/)
  assert.match(lookupSkill(files, "sphere syntax"), /draw sphere radius/)
  for (const query of ["color shape", "粒子颜色和形状"]) {
    assert.match(lookupSkill(files, query), /soft_dot` \/ `square` \/ `line/)
  }
  assert.match(lookupSkill(files, "repeat example"), /^examples\/.+\.mcfunction/)
})

test("returns a concise signature even if the bundled guide lists a bare name or omits the function", () => {
  for (const query of ["ease_in_out(t)", "ease_in_out 参数", "ease in out signature"]) {
    const result = lookupSkill(files, query)
    assert.match(result, /ease_in_out\(a, b, t\)/)
    assert.ok(result.length < 150)
  }
  const color = lookupSkill(files, "hsv() rgb() mix()")
  for (const signature of ["hsv(h, s, v)", "rgb(r, g, b)", "mix(a, b, t)"]) {
    assert.ok(color.includes(signature))
  }
  assert.match(lookupSkill(files, "ease_in_elastic()"), /外观曲线/)
  assert.match(lookupSkill(files, "hsv example"), /hsv\(h, s, v\)/)
  assert.match(lookupSkill(files, "trail_color"), /^references\//)
})

test("distinguishes a moving single point from a named point set", () => {
  for (const query of ["pointset draw points 单个点语法", "draw line points 单点 vec3 参数", "dynamic single point", "draw point"]) {
    const result = lookupSkill(files, query)
    assert.match(result, /draw curve vec3\(cos\(time\.s\), 0, sin\(time\.s\)\) render points samples 1/)
    assert.match(result, /命名点集用 `draw pointset`/)
    assert.ok(result.length < 250)
  }
  assert.match(lookupSkill(files, "draw pointset syntax"), /pointset define/)
  assert.match(lookupSkill(files, "单点示例"), /^examples\/motion\/staggered-lift\.mcfunction/)
})

test("formula hint lookup exposes signatures and argument constraints", () => {
  assert.match(formulaHelp("math.polar") ?? "", /polar\(r, theta\[, y\]\).*弧度/)
  assert.match(formulaHelp("distance") ?? "", /distance\(a, b\).*同维/)
  assert.match(formulaHelp("rand01") ?? "", /rand01\(channel\).*整数字面量/)
  assert.match(formulaHelp("normalize") ?? "", /normalize\(v\).*零向量/)
  assert.equal(formulaHelp("trail_color"), undefined)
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
    assert.ok(url.pathname.endsWith(`/assets/Design-Particle-VFX-v${skillVersion}.zip`))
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

test("tool hints preserve exact file access, condense references and provide concrete grammar", () => {
  assert.equal(lookupToolHint(files,"SKILL.md",9),lookupSkill(files,"SKILL.md",9))
  const hint = lookupToolHint(files,"glow 语法")
  assert.match(hint,/references\/syntax-and-dsl\.md\n\d+ /)
  assert.ok(hint.length < 700)
  assert.match(lookupToolHint(files,"draw circle radius 语法"),/radius \(2\)/)
  assert.match(lookupToolHint(files,"球面旋转时间循环"),/spherical/)
  assert.match(lookupToolHint(files,"螺旋曲线"),/render ribbon/)
  assert.match(lookupToolHint(files,"render ribbon look 块内可用变量 sample.u size 表达式 花瓣宽度"),/size 必须为静态正数/)
  assert.match(lookupToolHint(files,"内置数学函数 随机 rand noise floor fract TAU sin cos smoothstep"),/noise\(x,y,z/)
  assert.match(lookupToolHint(files,"时间变量 T 含义 秒 归一化"),/time\.s/)
  assert.match(lookupToolHint(files,"ease_in_out 的参数"),/ease_in_out\(0, 1, p\)/)
})
