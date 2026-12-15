import { t } from './i18n.ts'
// Design-Particle-VFX v5.3 §§1–4 and references/visual-tuning.md.
// These are technique hints. The user's subject, style and constraints take precedence.
export const composeSyntax = `pdraw particle compose my_effect at ~ ~2 ~ {
  let p = time.s / 5;
  repeat 3 as part {
    let a = TAU * part.index / 3 + p;
    let r = sample.u * smoothstep(0,0.4,p);
    draw curve vec3(r*cos(a), r*r, r*sin(a)) render ribbon samples 64 {
      look { color = rgb(0.2,0.7,1); alpha = 1-smoothstep(0.7,0.95,p); size 0.11; glow additive; }
    }
  }
  life 100;
}`
export const composeRules = () => t('agent.composeRules')
export const circleSyntax = 'pdraw particle compose my_ring at ~ ~2 ~ { draw circle plane xz radius (2) render ribbon samples 96 { look { color = rgb(0.2,0.7,1); alpha = 1-smoothstep(4,4.75,time.s); size 0.11; glow additive; } } life 100; }'
export const emitterSyntax = 'pdraw particle emitter mist at ~ ~1 ~ { emit burst count 20; life 60 ticks; init { let k = rand01(0); }; frame { let p = particle.progress; pos = vec3(k - 0.5, p * 2, 0); color = rgb(0.7,0.7,0.7); color.a = 1 - smoothstep(0.4,0.9,p); scale = 0.3; }; look { texture particle:minecraft:campfire_cosy_smoke@10; glow none; }; }'

export function syntaxBrief(request: string) {
  if (/原版|vanilla|minecraft[- ]style|emitter|发射器/i.test(request))
    return t('agent.emitterExample', { example: emitterSyntax })
  const example = /圆环|圆形|\bring\b|circle/i.test(request) ? circleSyntax : composeSyntax
  return t('agent.composeExample', { example, rules: composeRules() })
}

export function designBrief(request: string, existing: boolean) {
  if (/不(?:要|用)?(?:改|写|生成)(?:代码|文件|动|了|[，。]|$)|只(?:读|解释|分析|检查)|报错|修复|排错|debug|fix\b|explain\b|参数个数|语法是什么|怎么写|如何使用|\b(?:do not|don't|no need to) (?:edit|write|generate|change)\b|\b(?:just|only) (?:read|explain|analyze|check|review)\b|\b(?:what is the syntax|how (?:do I|to) (?:write|use))\b/i.test(request)) return ''
  if (existing && /只(?:把|改|调|替换|修改)|其[余他].{0,5}(?:不变|保持)|保持[其原]|\bsamples?\s+\d|\bsize\s+\d|\bonly\b/i.test(request)) return ''
  if (existing && !/设计|美化|绘制|生成|特效|效果|改成|变成|做成|风格|爆发|爆炸|重做|视觉|动画|design|create|effect|animate/i.test(request)) return ''
  if (/^(你好|谢谢|hello|hi|thanks|thank you|你是谁|你能做什么|who are you|what can you do)[!！.。?？\s]*$/i.test(request)) return ''
  const vanilla = /原版|vanilla|minecraft[- ]style/i.test(request)
  const simple = /极简|简单|单纯|圆环|2d|二维|平面|几何图形|简洁|simple|minimal/i.test(request)
  const object = /立体|建筑|造型|雕塑|器物|翻页|机械|3d|sculpt|structure/i.test(request)
  const loop = !/不循环|非循环|不重复|\b(?:non[- ]?looping|no loop|do not loop|don't loop|no repeat)\b/i.test(request) && /循环|无缝|loop|seamless/i.test(request)
  const guidance = vanilla
    ? t('agent.designVanilla')
    : simple
      ? t('agent.designSimple')
      : object
        ? t('agent.designObject')
        : t('agent.designGeneral')
  const notes = [t('agent.designIntro', { guidance })]
  if (!vanilla) {
    if (!simple && (object || /花|叶|翼|羽|蝶|鱼|龙|鸟|莲|树|鲸|flower|wing|leaf/i.test(request)))
      notes.push(t('agent.designSurfaces'))
    if (/环|线|螺旋|轨|带|弧|丝|曲|ribbon|line|helix|ring/i.test(request))
      notes.push(t('agent.designRibbons'))
    if (/球|sphere/i.test(request)) notes.push(t('agent.designSphere'))
    if (!simple && existing) notes.push(t('agent.designRepeat'))
  }
  if (loop) notes.push(t('agent.designLoop'))
  else if (!/静态|静止|static|still/i.test(request)) notes.push(t('agent.designFinite'))
  if (existing) notes.push(t('agent.designExisting'))
  return notes.join('')
}
