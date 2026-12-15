export const filmstripAnalysis = {
  'filmstrip.analysis': ['胶片像素估算 · {findings}', 'Filmstrip pixel estimates · {findings}'],
  'filmstrip.faint': ['{times} 可辨亮部极少', '{times} very little discernible light'],
  'filmstrip.small': ['{times} 显亮区域集中在很小的范围', '{times} illuminated detail concentrated in a small area'],
  'filmstrip.white': ['{times} 有大片近白高亮', '{times} broad near-white highlights'],
  'filmstrip.edge': ['{times} 有明显高亮贴近画边', '{times} prominent highlights near the edge'],
  'filmstrip.still': ['{times} 各采样帧的发光区域布局相近', '{times} similar highlight layout across samples'],
} as const satisfies Record<string, readonly [string, string]>
