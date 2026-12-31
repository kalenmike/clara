import { describe, expect, it } from 'vitest'
import { resolvePermissionIndex } from '@/features/chat/use-permission-queue'

const pages = (...ids: string[]) => ids.map((id) => ({ id }))

describe('resolvePermissionIndex', () => {
  it('starts at the first request', () => {
    expect(resolvePermissionIndex(pages('p1', 'p2', 'p3'), { id: null, index: 0 })).toBe(0)
  })

  it('advances to the next request when the selected one clears', () => {
    expect(resolvePermissionIndex(pages('p2', 'p3'), { id: 'p1', index: 0 })).toBe(0)
    expect(resolvePermissionIndex(pages('p1', 'p3'), { id: 'p2', index: 1 })).toBe(1)
  })

  it('falls back to the previous request when the last one clears', () => {
    expect(resolvePermissionIndex(pages('p1', 'p2'), { id: 'p3', index: 2 })).toBe(1)
  })

  it('keeps the selected request when a different request clears', () => {
    expect(resolvePermissionIndex(pages('p2', 'p3'), { id: 'p2', index: 1 })).toBe(0)
  })

  it('returns no index for an empty queue', () => {
    expect(resolvePermissionIndex([], { id: 'p1', index: 0 })).toBe(-1)
  })
})
