import { describe, expect, it } from 'vitest'
import {
  advanceRain,
  createRainState,
  RAIN_COLUMN_WIDTH,
  RAIN_FONT_SIZE,
  RAIN_GLYPHS,
  RAIN_RADIUS,
  RAIN_SPEED_MAX,
  RAIN_SPEED_MIN,
  RAIN_TRAIL_MAX,
  RAIN_TRAIL_MIN,
  type RainGlyph,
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

function glyphAt(x: number): RainGlyph {
  return { x, glyph: '0', bumpSide: 0 }
}

describe('createRainState', () => {
  it('uses printable ASCII glyphs that any monospace font can render', () => {
    for (const glyph of RAIN_GLYPHS) {
      expect(glyph.charCodeAt(0)).toBeGreaterThanOrEqual(33)
      expect(glyph.charCodeAt(0)).toBeLessThanOrEqual(126)
    }
  })

  it('doubles the old column density with every glyph starting at the base column', () => {
    const state = createRainState(300, 200, RAIN_FONT_SIZE, seeded(1))

    expect(state.streams).toHaveLength(Math.ceil(300 / RAIN_COLUMN_WIDTH))
    expect(state.streams[0]?.baseX).toBe(0)
    expect(state.streams[1]?.baseX).toBe(RAIN_COLUMN_WIDTH)
    for (const stream of state.streams) {
      expect(stream.headY).toBeGreaterThanOrEqual(0)
      expect(stream.headY).toBeLessThan(200)
      expect(stream.glyphs.length).toBeGreaterThanOrEqual(RAIN_TRAIL_MIN)
      expect(stream.glyphs.length).toBeLessThanOrEqual(RAIN_TRAIL_MAX)
      for (const glyph of stream.glyphs) expect(glyph.x).toBe(stream.baseX)
      expect(stream.vy).toBeGreaterThanOrEqual(RAIN_SPEED_MIN)
      expect(stream.vy).toBeLessThanOrEqual(RAIN_SPEED_MAX)
    }
  })
})

describe('advanceRain', () => {
  it('falls straight down without moving any glyph sideways', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(2))
    const stream = state.streams[0]!
    const before = stream.headY

    advanceRain(state, 0.05, null, seeded(3))

    expect(stream.headY).toBeCloseTo(before + stream.vy * 0.05, 5)
    for (const glyph of stream.glyphs) expect(glyph.x).toBe(stream.baseX)
  })

  it('bumps only the glyphs inside the pointer ring', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(4))
    const stream = state.streams[0]!
    stream.glyphs = Array.from({ length: 12 }, () => glyphAt(stream.baseX))
    stream.headY = 120
    stream.fallbackSide = 1

    stepWith(state, 6, { x: stream.baseX, y: 120, strength: 1 })

    expect(stream.glyphs[0]!.x).toBeGreaterThan(stream.baseX)
    // Twelve glyphs span 154px, so the last one is outside a 120px ring.
    expect(stream.glyphs[11]!.x).toBe(stream.baseX)
  })

  it('stops moving a bumped glyph as soon as the pointer is gone', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(5))
    const stream = state.streams[0]!
    stream.glyphs = Array.from({ length: 12 }, () => glyphAt(stream.baseX))
    stream.headY = 120
    stream.fallbackSide = 1

    stepWith(state, 6, { x: stream.baseX, y: 120, strength: 1 })
    const bumpedX = stream.glyphs[0]!.x
    const bumpedY = stream.headY
    expect(bumpedX).toBeGreaterThan(stream.baseX)

    stepWith(state, 10, null)

    expect(stream.glyphs[0]!.x).toBe(bumpedX)
    expect(stream.headY).toBeGreaterThan(bumpedY)
    expect(stream.glyphs[0]!.bumpSide).toBe(0)
  })

  it('picks a stable fallback side when the cursor is exactly centered', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(6))
    const stream = state.streams[0]!
    stream.glyphs = [glyphAt(stream.baseX)]
    stream.headY = 120
    stream.fallbackSide = -1

    stepWith(state, 6, { x: stream.baseX, y: 120, strength: 1 })

    expect(stream.glyphs[0]!.x).toBeLessThan(stream.baseX)
  })

  it('leaves glyphs alone outside the pointer radius', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(7))
    const stream = state.streams[0]!
    stream.glyphs = [glyphAt(stream.baseX)]
    stream.headY = 120

    stepWith(state, 6, {
      x: stream.baseX + RAIN_RADIUS + 1,
      y: 120,
      strength: 1,
    })

    expect(stream.glyphs[0]!.x).toBe(stream.baseX)
  })

  it('resets bumped offsets when a stream recycles', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(8))
    const stream = state.streams[0]!
    stream.glyphs[0]!.x = stream.baseX + 40
    stream.headY = state.height + stream.glyphs.length * state.fontSize + 1

    advanceRain(state, 0, null, seeded(9))

    expect(stream.headY).toBeLessThan(0)
    for (const glyph of stream.glyphs) expect(glyph.x).toBe(stream.baseX)
  })
})
