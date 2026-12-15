import { t } from './i18n.ts'
import { maxFilmstripFrames, type Filmstrip } from './viewer-protocol.ts'

const pageSize = 6 // Matches the Viewer filmstrip layout.
const layoutWidth = 16
const layoutHeight = 12

export function measureFramePixels(width: number, height: number, rgba: Uint8ClampedArray) {
  const across = new Uint32Array(width)
  const vertical = new Uint32Array(height)
  const layout = new Uint32Array(layoutWidth * layoutHeight)
  const edgeX = Math.ceil(width * .03)
  const edgeY = Math.ceil(height * .03)
  let usable = 0, lit = 0, core = 0, white = 0, edge = 0
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y * layoutHeight / height) * layoutWidth
    for (let x = 0; x < width; x++) {
      // The Viewer paints the timestamp near the top-left in a 19-pixel
      // label. Keep the crop in source pixels and leave a JPEG bleed margin.
      if (x < 110 && y < 31) continue
      usable++
      const pixel = 4 * (y * width + x)
      if (rgba[pixel + 3] < 128) continue
      const r = rgba[pixel], g = rgba[pixel + 1], b = rgba[pixel + 2]
      const max = Math.max(r, g, b)
      // The backdrop and grid are dark. Saturated light survives even
      // when its luma is low (for example a blue or violet glow).
      if (max < 92) continue
      const min = Math.min(r, g, b)
      const luma = .2126 * r + .7152 * g + .0722 * b
      if (luma < 92 && (max < 136 || max - min < 62)) continue
      lit++
      across[x]++
      vertical[y]++
      layout[row + Math.floor(x * layoutWidth / width)]++
      if (luma < 120 && (max < 172 || max - min < 76)) continue
      core++
      if (min >= 236) white++
      if (x < edgeX || width - x <= edgeX || y < edgeY || height - y <= edgeY) edge++
    }
  }
  const fraction = lit / (usable || 1)
  const faint = fraction < .00045
  const small = !faint && fraction < .035 &&
    brightSpan(across, lit) < .23 * width && brightSpan(vertical, lit) < .23 * height
  return {
    faint, small, fraction, lit, layout,
    white: white >= .016 * usable && white >= .24 * core,
    edge: edge >= .001 * usable && edge >= .065 * core,
  }
}

function brightSpan(counts: Uint32Array, total: number) {
  let before = 0, after = 0, start = 0, end = counts.length - 1
  const trim = .025 * total
  while (start < end && before + counts[start] <= trim) before += counts[start++]
  while (end > start && after + counts[end] <= trim) after += counts[end--]
  return end - start + 1
}

type Pixels = ReturnType<typeof measureFramePixels>
const stamp = (time: number) => Number(time.toFixed(2)) + 's'
const range = (start: number, end: number) => start === end ? stamp(start) : stamp(start) + '–' + stamp(end)

function eventTimes(frames: Pixels[], times: number[], flag: 'faint' | 'small' | 'white' | 'edge') {
  const groups: string[] = []
  for (let i = 0; i < frames.length;) {
    if (!frames[i][flag]) { i++; continue }
    const start = i++
    while (i < frames.length && frames[i][flag] && times[i] - times[i - 1] <= 2) i++
    groups.push(range(times[start], times[i - 1]))
  }
  return groups.length > 4 ? groups.slice(0, 4).join(', ') + ' …' : groups.join(', ')
}

function similarLayout(reference: Pixels, next: Pixels) {
  if (reference.faint || reference.small || next.faint || next.small) return false
  if (Math.abs(next.fraction - reference.fraction) > .14 * reference.fraction) return false
  let difference = 0
  for (let i = 0; i < reference.layout.length; i++) {
    difference += Math.abs(reference.layout[i] / reference.lit - next.layout[i] / next.lit)
  }
  return difference < .19
}

function longestSimilarLayout(frames: Pixels[], times: number[]) {
  let longest: { start: number; end: number } | undefined
  for (let start = 0; start < frames.length - 2; start++) {
    for (let end = start + 1; end < frames.length; end++) {
      if (times[end] - times[end - 1] > 2 || !similarLayout(frames[start], frames[end])) break
      const duration = times[end] - times[start]
      if (end - start >= 2 && duration >= 1 && (!longest || duration > longest.end - longest.start))
        longest = { start: times[start], end: times[end] }
    }
  }
  return longest
}

export function summarizeFilmstrip(frames: Pixels[], times: number[], unitsPerPixel?: number, source?: string) {
  if (frames.length !== times.length) return ''
  const findings: string[] = []
  for (const flag of ['faint', 'small', 'white', 'edge'] as const) {
    const group = eventTimes(frames, times, flag)
    if (group) findings.push(t(`filmstrip.${flag}`, { times: group }))
  }
  const dim = frames.filter(f => f.small || f.faint).length
  if (unitsPerPixel && unitsPerPixel > 0 && Number.isFinite(unitsPerPixel) && dim >= 2) {
    // A sparse, wide contour can span the entire tile while each stroke is
    // smaller than a pixel. Compare only explicit scalar size declarations.
    const literals = (source ?? '').replace(/\/\*[\s\S]*?\*\/|#[^\n]*/g,' ')
    const sizes = Array.from(literals.matchAll(/\bsize\s+([\d.]+)\s*;/g), m => Number(m[1]))
      .filter(n => n > 0 && Number.isFinite(n)).sort((a,b) => a-b)
    const middle = Math.floor(sizes.length/2)
    const size = sizes.length % 2 ? sizes[middle] : ((sizes[middle-1] ?? 0) + (sizes[middle] ?? 0)) / 2
    if (sizes.length >= 3 && size < unitsPerPixel) {
      findings.push(t('filmstrip.subpixel', {
        size:Number(size.toPrecision(4)), px:Number((size/unitsPerPixel).toPrecision(2)),
        gain:Number(Math.min(5,2*unitsPerPixel/size).toFixed(1)),
      }))
    } else if (dim >= frames.length/2) {
      findings.push(t('filmstrip.scale', {size:Number((2 * unitsPerPixel).toPrecision(2))}))
    }
  }
  const still = longestSimilarLayout(frames, times)
  if (still) findings.push(t('filmstrip.still', { times: range(still.start, still.end) }))
  return findings.length ? t('filmstrip.analysis', { findings: findings.join(' · ') }) : ''
}

export async function measureFilmstrip(strip: Filmstrip, source?: string): Promise<string> {
  const { images, times } = strip
  if (typeof document === 'undefined' || !times.length || times.length > maxFilmstripFrames ||
      images.length !== Math.ceil(times.length / pageSize) ||
      times.some((time, i) => !Number.isFinite(time) || time < 0 || (i > 0 && time <= times[i - 1]))) return ''
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return ''
    const frames: Pixels[] = []
    for (const [page, url] of images.entries()) {
      if (!/^data:image\/(?:jpeg|png);base64,/i.test(url)) return ''
      const image = document.createElement('img')
      image.src = url
      await image.decode()
      const count = Math.min(pageSize, times.length - page * pageSize)
      const columns = Math.min(3, count), rows = Math.ceil(count / columns)
      const width = image.naturalWidth / columns, height = image.naturalHeight / rows
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 128 || height < 96 ||
          Math.max(width, height) > 420) return ''
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      context.drawImage(image, 0, 0)
      for (let i = 0; i < count; i++) {
        const pixels = context.getImageData(i % columns * width, Math.floor(i / columns) * height, width, height)
        frames.push(measureFramePixels(width, height, pixels.data))
      }
    }
    return summarizeFilmstrip(frames, times, strip.unitsPerPixel, source)
  } catch {
    return ''
  }
}
