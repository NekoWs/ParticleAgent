import { t } from './i18n.ts'
import type { Frame, Point, Preview } from 'particle-viewer/src/preview/model.ts'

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

// Inspection happens once per request. Include full geometry here, even
// narrow or curved parts that can fall between timeline sampling strides.
export function visibleBounds(frame: Frame, trailPath: typeof import('particle-viewer/src/preview/trails.ts').trailPath) {
  const low: [number,number,number] = [Infinity,Infinity,Infinity]
  const high: [number,number,number] = [-Infinity,-Infinity,-Infinity]
  function expand(x:number, y:number, z:number, r:number) {
    low[0] = Math.min(low[0],x-r)
    low[1] = Math.min(low[1],y-r)
    low[2] = Math.min(low[2],z-r)
    high[0] = Math.max(high[0],x+r)
    high[1] = Math.max(high[1],y+r)
    high[2] = Math.max(high[2],z+r)
  }
  function radius(look: Point['look'], scale: number, morph?: number) {
    const diameter = Math.max(...(look.size ?? [1,1])) * (look.size && !look.relativeSize ? 1 : .2)
    return .5 * (morph === undefined ? diameter * scale : .2 * morph)
  }
  function include(p: Point, endpoint = false) {
    if (!p.look.light_only && (endpoint || p.color[3] > 0 && (p.morphSize ?? p.scale) > 0))
      expand(...p.position, radius(p.look, p.scale, p.morphSize))
  }
  for (const p of frame.regularPoints ?? (frame.densePoints ? [] : frame.points)) include(p)
  for (const { values, origin, look, count } of frame.densePoints ?? []) {
    if (look.light_only) continue
    const r = radius(look,1)
    for (let i = 0; i < count * stride; i += stride) {
      if (values[i+6] > 0 && values[i+7] > 0)
        expand(origin[0]+values[i],origin[1]+values[i+1],origin[2]+values[i+2], r*values[i+7])
    }
  }
  for (const segment of frame.segments) {
    const ends = [segment.from, segment.to, ...('edge' in segment ? segment.edge : [])]
    if (ends.some(p => p.color[3] > 0)) for (const p of ends) include(p, true)
  }
  for (const trail of frame.trails ?? []) {
    const { point:p, opacity } = trail
    const [tail,head] = p.look.trail_color ?? []
    if (opacity <= 0 || p.look.light_only || Math.max(tail?.[3] ?? 0, head?.[3] ?? p.color[3]) <= 0) continue
    const r = radius(p.look, p.scale, p.morphSize) * Math.max(...(p.look.trail_width ?? [0,1]))
    for (const pos of trailPath(trail)) expand(...pos, r)
  }
  return Number.isFinite(low[0]) ? [low,high] : []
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

const visibleAlpha = .001 // ParticleViewer's sprite and ribbon alpha cutoff.
const auditTickRate = 20
const lookaround = 4
const auditSamples = 64
type RGB = [number, number, number]

function timelineSample(frame: Frame, tick: number) {
  let seen = 0, alpha = 0, light = 0
  let red = 0, green = 0, blue = 0
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  const anchors: number[] = []

  function sample(x: number, y: number, z: number, r: number, g: number, b: number, a: number, emission: number, weight: number) {
    if (a <= visibleAlpha) return
    const opacity = a * weight
    const brightness = (.2126 * r + .7152 * g + .0722 * b) * opacity * (1 + emission)
    light += brightness
    alpha += opacity
    red += r * brightness
    green += g * brightness
    blue += b * brightness
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)
    if (seen++ % 8 === 0) anchors.push(x, y, z)
  }

  const regular = frame.regularPoints ?? (frame.densePoints ? [] : frame.points)
  const pointCount = regular.length + (frame.densePoints?.reduce((sum, batch) => sum + batch.count, 0) ?? 0)
  function point(p: Point, weight: number) {
    if (!p.look.light_only && (p.morphSize ?? p.scale) > 0)
      sample(...p.position, ...p.color, p.look.emission ?? 0, weight)
  }
  function scan(exact = false) {
    // Fall back to the first visible primitive only when a stratified sample
    // found none. A small layer between sample indexes can still start a scene.
    const enough = () => exact && alpha > 0
    const step = exact ? 1 : Math.max(1, Math.ceil(pointCount / auditSamples))
    for (let i = 0; i < regular.length && !enough(); i += step) {
      point(regular[i], Math.min(step, pointCount - i))
    }
    let offset = regular.length
    for (const { values, count, origin, look } of frame.densePoints ?? []) {
      if (enough()) return
      if (!look.light_only) {
        for (let i = (step - offset % step) % step; i < count && !enough(); i += step) {
          const start = i * stride
          if (values[start + 7] > 0) sample(
            origin[0] + values[start], origin[1] + values[start + 1], origin[2] + values[start + 2],
            values[start + 3], values[start + 4], values[start + 5], values[start + 6],
            look.emission ?? 0, Math.min(step, pointCount - offset - i),
          )
        }
      }
      offset += count
    }
    const segmentStep = exact ? 1 : Math.max(1, Math.ceil(frame.segments.length / auditSamples))
    for (let i = 0; i < frame.segments.length && !enough(); i += segmentStep) {
      const segment = frame.segments[i]
      const weight = Math.min(segmentStep, frame.segments.length - i) / ('edge' in segment ? 4 : 2)
      point(segment.from, weight)
      point(segment.to, weight)
      if ('edge' in segment) {
        point(segment.edge[0], weight)
        point(segment.edge[1], weight)
      }
    }
    const trails = frame.trails ?? []
    const trailStep = exact ? 1 : Math.max(1, Math.ceil(trails.length / auditSamples))
    for (let i = 0; i < trails.length && !enough(); i += trailStep) {
      const { point: p, opacity, history } = trails[i]
      if (history.length < 2 || p.look.light_only) continue
      const [tail, head] = p.look.trail_color ?? []
      const [r, g, b, a] = head ?? p.color
      const tip = tail ?? [r, g, b, 0] as const
      const weight = Math.min(trailStep, trails.length - i) / 2
      sample(...p.position, r, g, b, a * opacity, p.look.emission ?? 0, weight)
      sample(...history.at(-1)!, tip[0], tip[1], tip[2], tip[3] * opacity, p.look.emission ?? 0, weight)
    }
  }
  scan()
  if (!alpha && (pointCount > auditSamples || frame.segments.length > auditSamples || (frame.trails?.length ?? 0) > auditSamples)) scan(true)
  return {
    tick, light, visible: alpha > 0, anchors,
    min: [minX,minY,minZ], max: [maxX,maxY,maxZ],
    span: alpha ? [maxX - minX, maxY - minY, maxZ - minZ] : [0, 0, 0],
    color: light ? [red / light, green / light, blue / light] as RGB : undefined,
  }
}

type AuditSample = ReturnType<typeof timelineSample>
type Span = { start: number; end: number }
const seconds = (tick: number) => Number((tick / auditTickRate).toFixed(3))
const hex = (color: RGB) => '#' + color.map(channel => Math.round(255 * channel).toString(16).padStart(2, '0')).join('')

function createTimelineAudit(duration: number) {
  const recent: AuditSample[] = []
  // Accumulate visible extents across the entire shot. Initial coordinates
  // of dormant particles may be well outside their actual motion.
  const low: [number,number,number] = [Infinity,Infinity,Infinity]
  const high: [number,number,number] = [-Infinity,-Infinity,-Infinity]
  const pulses: { row: AuditSample; prominence: number }[] = []
  let firstVisible: number | undefined
  let lastVisible: AuditSample | undefined
  let peak: AuditSample | undefined
  let blankStart: number | undefined
  let stillStart: number | undefined
  let gap: Span | undefined
  let still: Span | undefined
  let jump: { from: AuditSample; to: AuditSample; amount: number } | undefined
  let shift: { from: AuditSample; to: AuditSample; score: number } | undefined

  function observe(frame: Frame, tick: number) {
    const row = timelineSample(frame, tick)
    const previous = recent.at(-1)
    if (row.visible) {
      for (let axis = 0; axis < 3; axis++) {
        low[axis] = Math.min(low[axis], row.min[axis])
        high[axis] = Math.max(high[axis], row.max[axis])
      }
      firstVisible ??= tick
      lastVisible = row
      if (!peak || row.light > peak.light) peak = row
      if (blankStart !== undefined && (!gap || tick - blankStart > gap.end - gap.start))
        gap = { start: blankStart, end: tick }
      blankStart = undefined
    } else if (lastVisible) {
      blankStart ??= tick
    }

    if (previous) {
      const amount = Math.abs(row.light - previous.light)
      if (!jump || amount > jump.amount) jump = { from: previous, to: row, amount }
      const stationary = row.visible && previous.visible && previous.anchors.length === row.anchors.length &&
        row.anchors.every((coordinate, i) => Math.abs(coordinate - previous.anchors[i]) < .0001) &&
        row.span.every((span, i) => Math.abs(span - previous.span[i]) < .0001)
      if (stationary) {
        stillStart ??= previous.tick
        if (!still || tick - stillStart > still.end - still.start) still = { start: stillStart, end: tick }
      } else {
        stillStart = undefined
      }
    }

    recent.push(row)
    if (recent.length !== 2 * lookaround + 1) return
    const [oldest] = recent
    const color = row.color
    if (oldest.color && color) {
      const distance = Math.max(...oldest.color.map((channel, i) => Math.abs(channel - color[i])))
      const score = distance * Math.sqrt(Math.min(oldest.light, row.light))
      if (distance >= .1 && (!shift || score > shift.score)) shift = { from: oldest, to: row, score }
    }

    const candidate = recent[lookaround]
    if (candidate.light > 0 && recent.every(other => other.light <= candidate.light)) {
      const left = recent.slice(0, lookaround)
      const right = recent.slice(lookaround + 1)
      const baseline = Math.max(Math.min(...left.map(s => s.light)), Math.min(...right.map(s => s.light)))
      const prominence = candidate.light - baseline
      const overlapping = pulses.findIndex(({ row }) => Math.abs(row.tick - candidate.tick) <= lookaround)
      if (prominence > 0 && (overlapping === -1 || prominence > pulses[overlapping].prominence)) {
        if (overlapping !== -1) pulses.splice(overlapping, 1)
        pulses.push({ row: candidate, prominence })
        pulses.sort((a, b) => b.prominence - a.prominence)
        if (pulses.length > 3) pulses.pop()
      }
    }
    recent.shift()
  }

  function finish() {
    if (firstVisible === undefined || !lastVisible || !peak) return ''
    const first = seconds(firstVisible), last = seconds(lastVisible.tick)
    const tail = seconds(Math.max(0, duration - lastVisible.tick - 1))
    const events = [lastVisible.tick === duration
      ? t('audit.visibleAtEnd', { first, last })
      : t('audit.visibility', { first, last, tail })]
    if (gap && gap.end - gap.start >= lookaround)
      events.push(t('audit.gap', { start: seconds(gap.start), end: seconds(gap.end) }))
    const peakLight = peak.light
    if (peakLight) {
      const strength = (value: number) => Math.round(100 * value / peakLight)
      events.push(t('audit.peak', { time: seconds(peak.tick), span: peak.span.map(compact).join('×') }))
      const local = pulses.filter(item => strength(item.prominence) >= 5).sort((a, b) => a.row.tick - b.row.tick)
      if (local.length)
        events.push(t('audit.pulses', { peaks: local.map(({ row }) => `${seconds(row.tick)}s ${strength(row.light)}%`).join(' / ') }))
      if (jump && strength(jump.amount) >= 20)
        events.push(t('audit.jump', { start: seconds(jump.from.tick), end: seconds(jump.to.tick),
          before: strength(jump.from.light), after: strength(jump.to.light) }))
      if (lastVisible.tick < duration && strength(lastVisible.light) >= 25)
        events.push(t('audit.cut', { strength: strength(lastVisible.light) }))
      if (shift?.from.color && shift.to.color && strength(Math.min(shift.from.light, shift.to.light)) >= 12)
        events.push(t('audit.color', { start: seconds(shift.from.tick), end: seconds(shift.to.tick),
          before: hex(shift.from.color), after: hex(shift.to.color) }))
    }
    if (still && still.end - still.start >= 10)
      events.push(t('audit.still', { start: seconds(still.start), end: seconds(still.end) }))
    return t('audit.summary', { events: events.join(' · ') })
  }

  // Prioritize brief highlights and material shifts that an evenly spaced sheet would miss.
  function moments() {
    if (!peak?.light || !lastVisible || firstVisible === undefined) return []
    const key = [peak.tick, ...pulses.filter(p => p.prominence >= .05 * peak!.light).map(p => p.row.tick)]
    if (shift && Math.min(shift.from.light, shift.to.light) >= .12 * peak.light) key.push(shift.from.tick, shift.to.tick)
    return [...new Set(key)].map(seconds)
  }
  return { observe, finish, moments, bounds: () => lastVisible ? [low, high] : [] }
}

export function createVisualReview(duration: number, camera?: Preview['camera'], audit = false) {
  const outside = verticalFrustum(camera)
  const ticks = reviewProgress.map(fraction => Math.min(Math.round(duration * fraction), duration))
  const rows: ReturnType<typeof sampleFrame>[] = []
  const timeline = audit && duration > 0 ? createTimelineAudit(duration) : undefined
  let hasAlpha = false
  let firstVisible: { tick: number; row: ReturnType<typeof sampleFrame> } | undefined
  return {
    moments: () => timeline?.moments() ?? [],
    observe(frame: Frame, tick: number) {
      timeline?.observe(frame, tick)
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
      const audit = timeline?.finish()
      const bounds = rows.flatMap(row => row.bounds).concat(timeline?.bounds() ?? [])
      const withAudit = (review?: string) => [review, audit].filter(Boolean).join('\n')
      if (!rows.some(row => row.alpha) && firstVisible?.row.alpha) {
        const { tick, row } = firstVisible
        return { transparent, bounds, review: withAudit(t('agent.sampleMissing', { tick, count: row.count }) +
          t('agent.sampleMissingDetail', { alpha: compact(row.alpha / row.sampled), span: row.span.map(compact).join('×') })) }
      }
      if (!rows.some(row => row.sampled)) return { transparent, ...(audit ? { review: audit } : {}) }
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
      return { transparent, review: withAudit(review), bounds }
    },
  }
}
