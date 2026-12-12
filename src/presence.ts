import { useEffect, useState } from 'react'

export const exitRetention = 180
export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function useExitPresence<T>(value: T | undefined) {
  const [previous, setPrevious] = useState(value)
  if (value !== undefined && value !== previous) setPrevious(value)

  useEffect(() => {
    if (value !== undefined || previous === undefined) return
    if (reduceMotion()) {
      setPrevious(undefined)
      return
    }
    const timer = window.setTimeout(() => setPrevious(undefined), exitRetention)
    return () => window.clearTimeout(timer)
  }, [value, previous])

  return value ?? (previous !== undefined && !reduceMotion() ? previous : undefined)
}
