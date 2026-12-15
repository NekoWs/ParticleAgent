import { maxFilmstripFrames } from './viewer-protocol.ts'

// Keep a chronological overview, but allow two distinct flashes in one bin
// to borrow neighbouring slots. Manual filmstrips keep their exact spacing.
export function reviewTimes(duration: number, frames: number, moments: number[], previous?: number[]) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames)
    throw new RangeError('reviewTimes')
  // Match the previous draft unless doing so would miss a new key beat.
  if (Array.isArray(previous) && previous.length === frames &&
      previous.every((time, i) => Number.isFinite(time) && time >= 0 && time <= duration && (!i || time > previous[i-1])) &&
      moments.every(time => previous.some(old => Math.abs(old-time) < .001))) return [...previous]
  const width = duration / frames
  const slots = Array.from({length:frames}, (_,i) => width * (i + .5))
  const used = new Set<number>()
  for (const time of moments) {
    if (!Number.isFinite(time) || time < 0 || time >= duration) continue
    if ([...used].some(i => Math.abs(slots[i] - time) < width * .14)) continue
    const home = Math.floor(time / width)
    const choices = [home, home - 1, home + 1].filter(i =>
      i >= 0 && i < frames && !used.has(i) && (i === home || (i !== 0 && i !== frames - 1)))
    if (!choices.length) continue
    const closest = choices.sort((a,b) => Math.abs(slots[a] - time) - Math.abs(slots[b] - time))[0]
    slots[closest] = time
    used.add(closest)
  }
  return slots.sort((a,b) => a - b)
}
