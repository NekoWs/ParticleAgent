// Signatures and behavior from the ParticleViewer version bundled with ParticleAgent.
const entries = new Map([
  ["ease_linear", "`ease_linear(a, b, t)`：标量线性插值，t 不自动限制。"],
  ["ease_in_out", "`ease_in_out(a, b, t)` 需要三个标量。t 限制在 0..1 后在起点 a 和终点 b 间缓入缓出。对进度 p 缓动用 `ease_in_out(0, 1, p)`。"],
  ["clamp", "`clamp(x, lo, hi)` 将 x 限制到上下界之间。"],
  ["fract", "`fract(x)` 等于 x - floor(x)。如 `fract(time.s / 5)` 是五秒循环进度。"],
  ["mod", "`mod(x, y)` 等于 x - y * floor(x/y)，y 不能为 0。"],
  ["atan2", "`atan2(y, x)` 返回弧度角。"],
  ["acos", "`acos(x)` 输入限于 -1..1，输出弧度。"],
  ["pow", "`pow(x, y)` 返回 x 的 y 次幂，负底数配非整数指数会产生 NaN。"],
  ["ease_out_back", "`ease_out_back(a, b, t)`：三个标量参数。将输入 t 限制在 0..1，输出可越过终值后回到 b。"],
  ["ease_in_elastic", "`ease_in_elastic` 是尺寸、透明度等外观曲线的缓动名称。当前预览公式解析器没有 `ease_in_elastic(...)` 函数。"],
  ["smoothstep", "`smoothstep(lo, hi, x)`：把 x 在 lo..hi 中映射为 0..1，再应用三次平滑曲线，超出区间时取端点。"],
  ["mix", "`mix(a, b, t)`：a、b 均为标量、同维向量或同为 `color(...)` 颜色，t 为标量且不自动限制。可用 `mix(rgb(1, 0, 0), rgb(0, 0, 1), t)`。"],
  ["lerp", "`lerp(a, b, t)`：按 `a + (b - a) * t` 线性插值；t 不自动限制。"],
  ["rgb", "`rgb(r, g, b)`：返回三分量 RGB 向量。用作粒子颜色时各分量按 0..1 表示。"],
  ["hsv", "`hsv(h, s, v)`：返回 RGB 向量。色相 h 以一圈为 1 并自动循环，饱和度 s 和明度 v 限制在 0..1。"],
  ["color", "`color(r, g, b[, a])`：构造 RGBA 颜色，省略 a 时为 1。与 `rgb(...)` 的三分量向量类型不同。"],
  ["polar", "`polar(r, theta[, y])`：返回 `vec3(r * cos(theta), y, r * sin(theta))`，theta 用弧度，y 默认为 0。"],
  ["spherical", "`spherical(r, theta, phi)`：返回三维点，theta 为 XZ 平面方位角，phi 为相对 XZ 平面的仰角，两角均用弧度。"],
  ["rand", "`rand(seed)`：固定种子得到固定的 0..1 随机数，上界不含 1。"],
  ["rand01", "`rand01(channel)`：区块 emitter 提供的逐粒子稳定随机数；channel 必须是 0..2147483647 范围内的整数字面量。"],
  ["random", "`random()`：无参数随机数，上界不含 1。需要稳定结果时使用带种子的 `rand(seed)`。"],
  ["hash", "`hash(seed, salt)`：用种子与盐生成固定的 0..1 随机数，上界不含 1。"],
  ["hypot", "`hypot(x, y[, z])`：接收 2 或 3 个标量分量并返回欧氏长度。"],
  ["length", "`length(v)`：返回一个 2、3 或 4 维向量的欧氏长度。"],
  ["distance", "`distance(a, b)`：返回两个同维（2、3 或 4 维）向量之间的欧氏距离。"],
  ["normalize", "`normalize(v)` 或 `v.normalize()`：将向量归一化为单位长度，零向量保持为零。"],
  ["norm", "`norm(index, count)`：截断参数为整数，再计算 `index / max(count - 1, 1)`；负整数参数得到 NaN。"],
  ["bezier", "`bezier(p0, p1, p2, t)` 或 `bezier(p0, p1, p2, p3, t)`：二次或三次贝塞尔插值；控制点均为标量或同维向量，t 为标量。"],
])

export function formulaHelp(name: string): string | undefined {
  return entries.get(name.toLowerCase().replace(/^math\./, ""))
}

export function searchFormulaHelp(query: string): string | undefined {
  const words = query.normalize("NFKC").toLowerCase()
  const formulas = new Set<string>()
  for (const [name, help] of entries) {
    const identifier = name.replaceAll("_", "[_\\s-]+")
    const pattern = `(?<![a-z0-9_])${identifier}(?![a-z0-9_])`
    const commonWord = name === "color" || name === "random" || name === "length" || name === "distance"
    if (new RegExp(pattern).test(words) && (!commonWord || words === name
      || new RegExp(`${pattern}\\s*\\(`).test(words)
      || /函数|公式|签名|参数|\b(?:formula|function|signature|parameters?)\b/.test(words))) formulas.add(help)
    if (formulas.size === 5) break
  }
  if (formulas.size) return `粒子公式（当前预览解析器）\n${[...formulas].join("\n")}`
}
