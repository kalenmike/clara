import { describe, expect, it } from 'vitest'
import { nearestPosition } from '@/components/dev-tools/positions'

describe('nearestPosition', () => {
  const viewport = { width: 1000, height: 600 }

  it.each([
    [{ x: 100, y: 100 }, 'top-left'],
    [{ x: 900, y: 100 }, 'top-right'],
    [{ x: 100, y: 500 }, 'bottom-left'],
    [{ x: 900, y: 500 }, 'bottom-right'],
    [{ x: 500, y: 100 }, 'top-center'],
    [{ x: 500, y: 500 }, 'bottom-center'],
    [{ x: -50, y: 900 }, 'bottom-left'],
  ])('snaps %o to %s', (point, position) => {
    expect(nearestPosition(point, viewport)).toBe(position)
  })
})
