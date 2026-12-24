import { describe, expect, it } from 'vitest'
import { nearestCorner } from '@/components/dev-tools/corners'

describe('nearestCorner', () => {
  const viewport = { width: 1000, height: 600 }

  it.each([
    [{ x: 100, y: 100 }, 'top-left'],
    [{ x: 900, y: 100 }, 'top-right'],
    [{ x: 100, y: 500 }, 'bottom-left'],
    [{ x: 900, y: 500 }, 'bottom-right'],
    [{ x: -50, y: 900 }, 'bottom-left'],
  ])('snaps %o to %s', (point, corner) => {
    expect(nearestCorner(point, viewport)).toBe(corner)
  })
})
