import { t } from "./i18n.ts"

// Signatures and behavior from the ParticleViewer version bundled with ParticleAgent.
const names = [
  "ease_linear",
  "ease_in_out",
  "clamp",
  "fract",
  "mod",
  "atan2",
  "acos",
  "pow",
  "ease_out_back",
  "ease_in_elastic",
  "smoothstep",
  "mix",
  "lerp",
  "rgb",
  "hsv",
  "color",
  "polar",
  "spherical",
  "rand",
  "rand01",
  "random",
  "hash",
  "hypot",
  "length",
  "distance",
  "normalize",
  "norm",
  "bezier",
] as const

export function formulaHelp(name: string): string | undefined {
  const identifier = name.toLowerCase().replace(/^math\./, "")
  const key = names.find((entry) => entry === identifier)
  return key ? t(`skills.formula.${key}`) : undefined
}

export function searchFormulaHelp(query: string): string | undefined {
  const words = query.normalize("NFKC").toLowerCase()
  const formulas = new Set<string>()
  for (const name of names) {
    const identifier = name.replaceAll("_", "[_\\s-]+")
    const pattern = `(?<![a-z0-9_])${identifier}(?![a-z0-9_])`
    const commonWord = name === "color" || name === "random" || name === "length" || name === "distance"
    if (new RegExp(pattern).test(words) && (!commonWord || words === name
      || new RegExp(`${pattern}\\s*\\(`).test(words)
      || /函数|公式|签名|参数|\b(?:formula|function|signature|parameters?)\b/.test(words))) formulas.add(t(`skills.formula.${name}`))
    if (formulas.size === 5) break
  }
  if (formulas.size) return `${t("skills.formula.heading")}\n${[...formulas].join("\n")}`
}
