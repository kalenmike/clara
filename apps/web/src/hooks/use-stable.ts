import { useRef } from 'react'
import { replaceEqualDeep } from '@tanstack/react-query'

/**
 * Keep the previous value while a recomputed one is equal to it, so a child
 * comparing by identity is not told about a change that did not happen.
 */
export function useStable<T>(value: T, isEqual: (previous: T, next: T) => boolean): T {
  const ref = useRef(value)
  if (ref.current !== value && !isEqual(ref.current, value)) ref.current = value
  return ref.current
}

/**
 * Carry over every unchanged branch of a rebuilt plain-data tree. Only the
 * objects on the path to a real change get a new identity.
 */
export function useSharedStructure<T>(value: T): T {
  const ref = useRef(value)
  ref.current = replaceEqualDeep(ref.current, value)
  return ref.current
}

export function sameSet<T>(previous: ReadonlySet<T>, next: ReadonlySet<T>): boolean {
  if (previous.size !== next.size) return false
  for (const item of next) if (!previous.has(item)) return false
  return true
}

/** Equal when both hold the same values under the same keys, one level deep. */
export function shallowEqual<T extends Record<string, unknown>>(previous: T, next: T): boolean {
  const keys = Object.keys(next)
  if (keys.length !== Object.keys(previous).length) return false
  return keys.every((key) => Object.is(previous[key], next[key]))
}
