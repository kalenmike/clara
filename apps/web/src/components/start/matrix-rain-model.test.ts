import { describe, expect, it } from 'vitest'
import {
  advanceRain,
  createRainState,
  RAIN_COLUMN_WIDTH,
  RAIN_FONT_SIZE,
  RAIN_GLYPHS,
  RAIN_SPEED_MAX,
  RAIN_SPEED_MIN,
  RAIN_TRAIL_MAX,
  RAIN_TRAIL_MIN,
  type RainPointer,
} from '@/components/start/matrix-rain-model'

/** A small deterministic source so stream tests do not depend on Math.random. */
function seeded(seed: number): () => number {
  let value = seed
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296
    return value / 4294967296
  }
}

function stepWith(
  state: ReturnType<typeof createRainState>,
  steps: number,
  pointer: RainPointer | null
): void {
  for (let index = 0; index < steps; index += 1) {
    advanceRain(state, 0.05, pointer, seeded(100 + index))
  }
}

describe('createRainState', () => {
  it('uses printable ASCII glyphs that any monospace font can render', () => {
    for (const glyph of RAIN_GLYPHS) {
      expect(glyph.charCodeAt(0)).toBeGreaterThanOrEqual(33)
      expect(glyph.charCodeAt(0)).toBeLessThanOrEqual(126)
    }
  })

  it('doubles the old column density with a trail behind every head', () => {
    const state = createRainState(300, 200, RAIN_FONT_SIZE, seeded(1))

    expect(state.streams).toHaveLength(Math.ceil(300 / RAIN_COLUMN_WIDTH))
    expect(state.streams[0]?.headX).toBe(0)
    expect(state.streams[1]?.headX).toBe(RAIN_COLUMN_WIDTH)
    for (const stream of state.streams) {
      expect(stream.headY).toBeGreaterThanOrEqual(0)
      expect(stream.headY).toBeLessThan(200)
      expect(stream.trail).toHaveLength(stream.trailLength)
      expect(stream.trailLength).toBeGreaterThanOrEqual(RAIN_TRAIL_MIN)
      expect(stream.trailLength).toBeLessThanOrEqual(RAIN_TRAIL_MAX)
      expect(stream.trail[0]?.y).toBe(stream.headY - RAIN_FONT_SIZE)
      expect(stream.vx).toBe(0)
      expect(stream.vy).toBeGreaterThanOrEqual(RAIN_SPEED_MIN)
      expect(stream.vy).toBeLessThanOrEqual(RAIN_SPEED_MAX)
    }
  })
})

describe('advanceRain', () => {
  it('always falls downward', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(2))
    const stream = state.streams[0]!
    const before = stream.headY

    advanceRain(state, 0.05, null, seeded(3))

    expect(stream.headY).toBeCloseTo(before + stream.vy * 0.05, 5)
    expect(stream.vy).toBeGreaterThan(0)
  })

  it('deflects the head away from the pointer and keeps the new heading', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(4))
    const stream = state.streams[0]!
    stream.headX = 90
    stream.headY = 60
    stream.vx = 0
    stream.vy = 60

    const pointer = { x: 100, y: 120, strength: 1 }
    stepWith(state, 12, pointer)

    expect(stream.vx).toBeLessThan(0)
    expect(stream.headX).toBeLessThan(90)

    const drift = stream.vx
    const y = stream.headY
    stepWith(state, 20, null)

    expect(stream.vx).toBeCloseTo(drift, 6)
    expect(stream.headX).toBeLessThan(90)
    expect(stream.headY).toBeGreaterThan(y)
    expect(stream.trail[0]?.x).toBeGreaterThan(stream.headX)
  })

  it('picks the fallback side when the pointer is exactly centered', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(5))
    const stream = state.streams[0]!
    stream.headX = 100
    stream.headY = 60
    stream.fallbackSide = 1
    stream.deflectSide = 0

    stepWith(state, 8, { x: 100, y: 120, strength: 1 })
    expect(stream.vx).toBeGreaterThan(0)
  })

  it('recycles a stream after it clears the bottom', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(6))
    const stream = state.streams[0]!
    stream.headY = state.height + stream.trailLength * state.fontSize + 1

    advanceRain(state, 0, null, seeded(7))

    expect(stream.headY).toBeLessThan(0)
    expect(stream.vx).toBe(0)
  })

  it('recycles a stream that drifts off the side', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(8))
    const stream = state.streams[0]!
    stream.headX = state.width + stream.trailLength * state.fontSize + 1

    advanceRain(state, 0, null, seeded(9))

    expect(stream.headY).toBeLessThan(0)
    expect(stream.headX).toBeGreaterThanOrEqual(0)
    expect(stream.headX).toBeLessThanOrEqual(state.width)
  })
})
