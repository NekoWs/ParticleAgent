export const visualAudit = {
  'audit.summary': ['逐 tick 粒子属性估算（渲染前）\n{events}', 'Per-tick estimates from particle properties before rendering\n{events}'],
  'audit.visibility': ['可见 {first}–{last}s · 末尾留白约 {tail}s', 'Visible {first}–{last}s · about {tail}s of clear tail'],
  'audit.visibleAtEnd': ['可见 {first}–{last}s · 结束帧仍有输出', 'Visible {first}–{last}s · output remains at the end'],
  'audit.gap': ['中段空窗 {start}–{end}s', 'Interior gap {start}–{end}s'],
  'audit.peak': ['亮度总量峰值 {time}s · 该时刻跨度 XYZ 约 {span} 格', 'Peak brightness proxy at {time}s · approximate XYZ span {span} blocks'],
  'audit.pulses': ['局部亮度峰（相对全片最高）{peaks}', 'Local brightness peaks (relative to the scene maximum) {peaks}'],
  'audit.jump': ['邻帧最大亮度落差 {start}→{end}s（{before}%→{after}%）', 'Largest adjacent brightness change {start}→{end}s ({before}%→{after}%)'],
  'audit.cut': ['最后可见帧仍有峰值 {strength}% 的亮度，随后清空', 'Last visible tick still has {strength}% of peak brightness before clearing'],
  'audit.color': ['明显色变 {start}→{end}s（{before}→{after}）', 'Notable color shift {start}→{end}s ({before}→{after})'],
  'audit.still': ['{start}–{end}s 采样坐标几乎不动', 'Sampled positions are nearly unchanged from {start}–{end}s'],
} as const satisfies Record<string, readonly [string, string]>
