// Design-Particle-VFX v5.1 §§1–4 and references/visual-tuning.md.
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
export const composeRules = 'time.s 是秒。最外层末尾写一次 life 整数刻（20刻/秒），预览自动循环。let 都在 draw 前，尾块只放 look。size 正数，scale = 表达式。散点用 render points samples N，在 look 内加 style soft_dot 或 square，单点 N=1。glow 用 additive、normal 或 none。条件用 a ? b : c。'
export const circleSyntax = 'pdraw particle compose my_ring at ~ ~2 ~ { draw circle plane xz radius (2) render ribbon samples 96 { look { color = rgb(0.2,0.7,1); alpha = 1-smoothstep(4,4.75,time.s); size 0.11; glow additive; } } life 100; }'
export const emitterSyntax = 'pdraw particle emitter mist at ~ ~1 ~ { emit burst count 20; life 60 ticks; init { let k = rand01(0); }; frame { let p = particle.progress; pos = vec3(k - 0.5, p * 2, 0); color = rgb(0.7,0.7,0.7); color.a = 1 - smoothstep(0.4,0.9,p); scale = 0.3; }; look { texture particle:minecraft:campfire_cosy_smoke@10; glow none; }; }'

export function syntaxBrief(request: string) {
  if (/原版|vanilla|minecraft[- ]style|emitter|发射器/i.test(request))
    return 'emitter 语法示意，按主题更换贴图与动作。' + emitterSyntax
  const example = /圆环|圆形|\bring\b|circle/i.test(request) ? circleSyntax : composeSyntax
  return '以下示例仅供语法参考，自由设计。已知写法直接用，缺失语法一次集中查。\n' + example + '\n' + composeRules
}

export function designBrief(request: string, existing: boolean) {
  if (/不(?:要|用)?(?:改|写|生成)(?:代码|文件|动|了|[，。]|$)|只(?:读|解释|分析|检查)|报错|修复|排错|debug|fix\b|explain\b|参数个数|语法是什么|怎么写|如何使用/i.test(request)) return ''
  if (existing && /只(?:把|改|调|替换|修改)|其[余他].{0,5}(?:不变|保持)|保持[其原]|\bsamples?\s+\d|\bsize\s+\d|\bonly\b/i.test(request)) return ''
  if (existing && !/设计|美化|绘制|生成|特效|效果|改成|变成|做成|风格|爆发|爆炸|重做|视觉|动画|design|create|effect|animate/i.test(request)) return ''
  if (/^(你好|谢谢|hello|hi|你是谁|你能做什么)[!！.。?？\s]*$/i.test(request)) return ''
  const vanilla = /原版|vanilla|minecraft[- ]style/i.test(request)
  const simple = /极简|简单|单纯|圆环|2d|二维|平面|几何图形|简洁|simple|minimal/i.test(request)
  const object = /立体|建筑|造型|雕塑|器物|翻页|机械|3d|sculpt|structure/i.test(request)
  const loop = !/不循环|非循环|不重复/.test(request) && /循环|无缝|loop/i.test(request)
  const guidance = vanilla
    ? '原版质感优先 texture particle:minecraft:<名> 和 glow none，用惯性、漂移与消散表现层次。'
    : simple
      ? '保持指定维度、简洁轮廓与留白，精修线宽、间距与收尾。'
      : object
        ? '设计前先找出识别物体所需的比例、轮廓转折和负空间。部件共享锚点，表现剪影、厚度与遮挡。材质分暗面、包边与少量高光，运动遵循结构。'
        : '从主题本身提取独特剪影，主动作、局部响应和微细节错峰呼应。留白、纵深、明暗和色彩有主次，避免无关装饰。'
  const notes = ['按 Design-Particle-VFX，用户要求优先。' + guidance + ' 命令以 pdraw 开头，避免行尾注释。']
  if (!vanilla) {
    if (!simple && (object || /花|叶|翼|羽|蝶|鱼|龙|鸟|莲|树|鲸|flower|wing|leaf/i.test(request)))
      notes.push('有面的部件应有宽窄变化和收尖，可用双侧轮廓、渐变截面或密铺采样塑形，避免只画等宽中线。多层部件错开尺度、朝向和启动时刻。')
    if (/环|线|螺旋|轨|带|弧|丝|曲|ribbon|line|helix|ring/i.test(request))
      notes.push('连续主线优先 render ribbon，size 0.09–0.16，散点才用 points。')
    if (/球|sphere/i.test(request)) notes.push('球面可用 draw curve spherical(r, sample.index * 2.399963, asin(2 * sample.u - 1)) render points samples 512，半径 r 可随时间变化。')
    if (!simple && existing) notes.push('同类结构可用 repeat 3 as part { let k = part.index; … }。')
  }
  if (loop) notes.push('T 秒循环用 fract(time.s / T)，life 写 20*T 的整数结果，首尾位置和亮度衔接。')
  else if (!/静态|静止|static|still/i.test(request)) notes.push('有限演出有蓄势与重音，加速退场，结束前至少 0.25 秒淡尽。')
  if (existing) notes.push('沿用可用的命令，确保相机对准主体、主阶段完整入画。复杂公式拆成 let，rand(seed) 稳定，ease_in_out(0,1,p) 缓动。')
  return notes.join('')
}
