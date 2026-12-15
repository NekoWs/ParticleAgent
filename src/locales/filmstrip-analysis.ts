export const filmstripAnalysis = {
  'filmstrip.analysis': ['胶片像素估算 · {findings}', 'Filmstrip pixel estimates · {findings}'],
  'filmstrip.faint': ['{times} 可辨亮部极少', '{times} very little discernible light'],
  'filmstrip.small': ['{times} 显亮区域集中在很小的范围', '{times} illuminated detail concentrated in a small area'],
  'filmstrip.subpixel': ['多处 size 小于一个胶片像素。按目标深度、scale≈1 估算，size 中位数 {size} 格只占 {px} 像素。主笔可试约 {gain} 倍粒径，再实拍检查。不要增加点数来补宽度，保留细尘和透明层。', 'Several size literals fall below one filmstrip pixel. At target depth and scale≈1, median size {size} blocks spans just {px}px. Try roughly {gain}× the diameter on main strokes and recapture. Avoid adding points to compensate for width. Preserve fine dust and translucent layers.'],
  'filmstrip.scale': ['主视角目标深度上，胶片 2 像素约为 {size} 格。若主体线条断裂，核对 size × scale 和点间距，优先加粗主笔或填面。保留有意的暗部与细尘。', 'At the main view target, two filmstrip pixels span about {size} blocks. For broken strokes compare size × scale with sample spacing. Thicken key strokes or fill surfaces while preserving intentional shadows and dust.'],
  'filmstrip.white': ['{times} 有大片近白高亮', '{times} broad near-white highlights'],
  'filmstrip.edge': ['{times} 有明显高亮贴近画边', '{times} prominent highlights near the edge'],
  'filmstrip.still': ['{times} 各采样帧的发光区域布局相近', '{times} similar highlight layout across samples'],
} as const satisfies Record<string, readonly [string, string]>
