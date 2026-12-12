import { t } from './i18n.ts'
import type { Frame, Preview } from 'particle-viewer/src/preview/model.ts'

export const reviewProgress = [.15, .40, .65, .88] as const

const stride = 8 // ParticleViewer dense points pack local xyz, RGBA and scale.
const sampleLimit = 128

function hasNonzeroAlpha(frame: Frame) {
  if (!frame.count && !frame.trails?.length && !frame.segments.length) return false
  const regular = frame.regularPoints ?? (frame.densePoints ? undefined : frame.points)
  if (regular?.some(point => point.color[3] > 0)) return true
  for (const { values, count } of frame.densePoints ?? []) {
    for (let index = 0; index < count; index++) if (values[index * stride + 6] > 0) return true
  }
  return frame.segments.some(segment => segment.from.color[3] > 0 || segment.to.color[3] > 0 ||
    ('edge' in segment && segment.edge.some(point => point.color[3] > 0))) ||
    Boolean(frame.trails?.some(({ opacity, point }) => {
      const [tail, head] = point.look.trail_color ?? []
      return opacity > 0 && ((tail?.[3] ?? 0) > 0 || (head?.[3] ?? point.color[3]) > 0)
    }))
}

// Use the command's own camera to flag likely framing problems without
// penalizing user-controlled zoom, a passing spark or intentional cutaways.
function verticalFrustum(camera: Preview['camera']) {
  if (!camera) return
  const [x, y, z] = camera.position
  const dx = camera.target[0] - x, dy = camera.target[1] - y, dz = camera.target[2] - z
  const length = Math.hypot(dx, dy, dz)
  const horizontal = Math.hypot(dx, dz)
  if (!length || !horizontal) return
  const tangent = Math.tan(camera.fov * Math.PI / 360)
  return (px: number, py: number, pz: number) => {
    const depth = ((px - x) * dx + (py - y) * dy + (pz - z) * dz) / length
    const height = ((py - y) * length - depth * dy) / horizontal
    return depth <= 0 || Math.abs(height) > tangent * depth
  }
}

function sampleFrame(frame: Frame, outside?: ReturnType<typeof verticalFrustum>) {
  let clipped = 0
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  let sampled = 0, alpha = 0, red = 0, green = 0, blue = 0
  const sample = (x: number, y: number, z: number, r: number, g: number, b: number, a: number) => {
    sampled++
    if (!(a > 0)) return
    if (outside?.(x, y, z)) clipped += a
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)
    alpha += a
    red += r * a
    green += g * a
    blue += b * a
  }
  const step = Math.max(1, Math.ceil(frame.count / sampleLimit))
  const regular = frame.regularPoints ?? (frame.densePoints ? [] : frame.points)
  for (let index = 0; index < regular.length; index += step) {
    const point = regular[index]
    sample(...point.position, ...point.color)
  }
  let previousCount = regular.length
  for (const { values, count, origin } of frame.densePoints ?? []) {
    for (let index = (step - previousCount % step) % step; index < count; index += step) {
      const offset = index * stride
      sample(values[offset] + origin[0], values[offset + 1] + origin[1], values[offset + 2] + origin[2],
        values[offset + 3], values[offset + 4], values[offset + 5], values[offset + 6])
    }
    previousCount += count
  }
  const segmentStep = Math.max(1, Math.ceil(frame.segments.length / sampleLimit))
  for (let i = 0; i < frame.segments.length; i += segmentStep) {
    const { from, to } = frame.segments[i]
    sample(...from.position, ...from.color)
    if (i + segmentStep >= frame.segments.length) sample(...to.position, ...to.color)
  }
  if (!alpha && frame.trails?.length) {
    const trails = frame.trails
    const trailStep = Math.max(1, Math.ceil(trails.length / sampleLimit))
    for (let index = 0; index < trails.length; index += trailStep) {
      const { point, opacity } = trails[index]
      const [r, g, b, a] = point.look.trail_color?.[1] ?? point.look.trail_color?.[0] ?? point.color
      sample(...point.position, r, g, b, a * opacity)
    }
  }
  return {
    count: frame.count, sampled, clipped, alpha, red, green, blue,
    bounds: alpha ? [[minX,minY,minZ], [maxX,maxY,maxZ]] as [number,number,number][] : [],
    span: alpha ? [maxX - minX, maxY - minY, maxZ - minZ] : [0, 0, 0],
  }
}

const compact = (value: number) => String(Number(value.toPrecision(2)))

export function createVisualReview(duration: number, camera?: Preview['camera']) {
  const outside = verticalFrustum(camera)
  const ticks = reviewProgress.map(fraction => Math.min(Math.round(duration * fraction), duration))
  const rows: ReturnType<typeof sampleFrame>[] = []
  let hasAlpha = false
  let firstVisible: { tick: number; row: ReturnType<typeof sampleFrame> } | undefined
  return {
    observe(frame: Frame, tick: number) {
      if (!hasAlpha && hasNonzeroAlpha(frame)) {
        hasAlpha = true
        firstVisible = { tick, row: sampleFrame(frame) }
      }
      if (rows.length === ticks.length || tick !== ticks[rows.length]) return
      const row = sampleFrame(frame, outside)
      do rows.push(row)
      while (ticks[rows.length] === tick)
    },
    finish(count: number) {
      const transparent = count > 0 && !hasAlpha
      if (!rows.some(row => row.alpha) && firstVisible?.row.alpha) {
        const { tick, row } = firstVisible
        return { transparent, review: t('agent.sampleMissing', { tick, count: row.count }) +
          t('agent.sampleMissingDetail', { alpha: compact(row.alpha / row.sampled), span: row.span.map(compact).join('×') }) }
      }
      if (!rows.some(row => row.sampled)) return { transparent }
      const counts = rows.map(row => row.count).join('/')
      const alpha = rows.map(row => compact(row.alpha / (row.sampled || 1))).join('/')
      const brightness = rows.map(row => compact((.2126 * row.red + .7152 * row.green + .0722 * row.blue) / (row.sampled || 1))).join('/')
      const span = [0, 1, 2].map(axis => compact(Math.max(...rows.map(row => row.span[axis])))).join('×')
      const totalAlpha = rows.reduce((sum, row) => sum + row.alpha, 0)
      const color = totalAlpha ? t('agent.sampleColor', { color: (['red', 'green', 'blue'] as const).map(channel => {
        const value = rows.reduce((sum, row) => sum + row[channel], 0) / totalAlpha
        return Math.round(value * 255).toString(16).padStart(2, '0')
      }).join('') }) : ''
      const framing = rows.slice(1, 3).some(row => row.sampled >= 8 && row.clipped > row.alpha * .25)
        ? t('agent.sampleFraming') : ''
      const review = t('agent.sampleReview', { counts, alpha, brightness, span }) + color + framing
      return { transparent, review, bounds: rows.flatMap(row => row.bounds) }
    },
  }
}
