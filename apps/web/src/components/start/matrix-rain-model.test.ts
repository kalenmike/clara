import { describe, expect, it } from 'vitest'
import {
  advanceRain,
  createRainState,
  displaceGlyph,
  RAIN_FONT_SIZE,
  RAIN_GLYPHS,
  RAIN_RADIUS,
  RAIN_TRAIL_MAX,
  RAIN_TRAIL_MIN,
  RAIN_SPEED_MAX,
  RAIN_SPEED_MIN,
} from '@/components/start/matrix-rain-model'

/** A small deterministic source so column tests do not depend on Math.random. */
function seeded(seed: number): () => number {
  let value = seed
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296
    return value / 4294967296
  }
}

describe('createRainState', () => {
  it('uses printable ASCII glyphs that any monospace font can render', () => {
    for (const glyph of RAIN_GLYPHS) {
      expect(glyph.charCodeAt(0)).toBeGreaterThanOrEqual(33)
      expect(glyph.charCodeAt(0)).toBeLessThanOrEqual(126)
    }
  })

  it('builds one column per grid cell with a visible head', () => {
    const state = createRainState(300, 200, RAIN_FONT_SIZE, seeded(1))

    expect(state.drops).toHaveLength(Math.ceil(300 / RAIN_FONT_SIZE))
    expect(state.drops[0]?.x).toBe(0)
    expect(state.drops[1]?.x).toBe(RAIN_FONT_SIZE)
    for (const drop of state.drops) {
      expect(drop.y).toBeGreaterThanOrEqual(0)
      expect(drop.y).toBeLessThan(200)
      expect(drop.trail).toBeGreaterThanOrEqual(RAIN_TRAIL_MIN)
      expect(drop.trail).toBeLessThanOrEqual(RAIN_TRAIL_MAX)
      expect(drop.glyphs).toHaveLength(drop.trail)
      expect(drop.speed).toBeGreaterThanOrEqual(RAIN_SPEED_MIN)
      expect(drop.speed).toBeLessThanOrEqual(RAIN_SPEED_MAX)
    }
  })
})

describe('advanceRain', () => {
  it('moves the head down by its speed', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(2))
    const drop = state.drops[0]!
    const before = drop.y

    advanceRain(state, 0.05)

    expect(drop.y).toBeCloseTo(before + drop.speed * 0.05, 5)
  })

  it('recycles a column only after its trail clears the bottom', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(3))
    const drop = state.drops[0]!
    drop.y = state.height + drop.trail * state.fontSize - 1

    advanceRain(state, 0)
    expect(drop.y).toBeGreaterThan(state.height)

    drop.y = state.height + drop.trail * state.fontSize + 1
    advanceRain(state, 0)
    expect(drop.y).toBeLessThan(0)
  })
})

describe('displaceGlyph', () => {
  const pointer = { x: 100, y: 100, strength: 1 }

  it('leaves glyphs outside the radius alone', () => {
    expect(displaceGlyph(100 + RAIN_RADIUS, 100, pointer)).toEqual({
      x: 100 + RAIN_RADIUS,
      y: 100,
    })
  })

  it('pushes glyphs away from the pointer', () => {
    const pushed = displaceGlyph(110, 100, pointer)

    expect(pushed.x).toBeGreaterThan(110)
    expect(pushed.y).toBeCloseTo(100, 5)
  })

  it('scales the push with pointer strength', () => {
    const full = displaceGlyph(110, 100, pointer)
    const half = displaceGlyph(110, 100, { ...pointer, strength: 0.5 })

    expect(half.x - 110).toBeLessThan(full.x - 110)
    expect(half.x).toBeGreaterThan(110)
  })

  it('ignores an inactive pointer', () => {
    expect(displaceGlyph(110, 100, { ...pointer, strength: 0 })).toEqual({ x: 110, y: 100 })
    expect(displaceGlyph(110, 100, null)).toEqual({ x: 110, y: 100 })
  })
})
