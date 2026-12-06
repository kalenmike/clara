import { describe, expect, it } from 'vitest'
import {
  advanceRain,
  createRainState,
  RAIN_BURST_COUNT,
  RAIN_BURST_LIMIT,
  RAIN_BURST_SPREAD,
  RAIN_COLUMN_WIDTH,
  RAIN_FONT_SIZE,
  RAIN_GLYPHS,
  RAIN_RADIUS,
  RAIN_SPEED_MAX,
  RAIN_SPEED_MIN,
  RAIN_TRAIL_MAX,
  RAIN_TRAIL_MIN,
  spawnRainBurst,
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

function glyphAt(x: number, response = 1): RainGlyph {
  return { x, vx: 0, glyph: '0', bumpSide: 0, response }
}

function pointerAt(x: number, y: number, vx = 0): RainPointer {
  return { x, y, strength: 1, vx }
}

function singleGlyphState(seed: number) {
  const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(seed))
  const stream = state.streams[0]!
  stream.glyphs = [glyphAt(stream.baseX)]
  stream.headY = 120
  stream.fallbackSide = 1
  return { state, stream }
}

describe('createRainState', () => {
  it('uses printable ASCII glyphs that any monospace font can render', () => {
    for (const glyph of RAIN_GLYPHS) {
      expect(glyph.charCodeAt(0)).toBeGreaterThanOrEqual(33)
      expect(glyph.charCodeAt(0)).toBeLessThanOrEqual(126)
    }
  })

  it('starts every glyph at its base column with its own weight', () => {
    const state = createRainState(300, 200, RAIN_FONT_SIZE, seeded(1))

    expect(state.streams).toHaveLength(Math.ceil(300 / RAIN_COLUMN_WIDTH))
    expect(state.streams[0]?.baseX).toBe(0)
    expect(state.streams[1]?.baseX).toBe(RAIN_COLUMN_WIDTH)
    for (const stream of state.streams) {
      expect(stream.headY).toBeGreaterThanOrEqual(0)
      expect(stream.headY).toBeLessThan(200)
      expect(stream.glyphs.length).toBeGreaterThanOrEqual(RAIN_TRAIL_MIN)
      expect(stream.glyphs.length).toBeLessThanOrEqual(RAIN_TRAIL_MAX)
      for (const glyph of stream.glyphs) {
        expect(glyph.x).toBe(stream.baseX)
        expect(glyph.vx).toBe(0)
        expect(glyph.response).toBeGreaterThanOrEqual(0.75)
        expect(glyph.response).toBeLessThanOrEqual(1.25)
      }
      expect(stream.vy).toBeGreaterThanOrEqual(RAIN_SPEED_MIN)
      expect(stream.vy).toBeLessThanOrEqual(RAIN_SPEED_MAX)
      expect(stream.burst).toBe(false)
    }
  })
})

describe('spawnRainBurst', () => {
  it('starts a cluster of burst streams at the click point', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(14))
    const before = state.streams.length

    spawnRainBurst(state, 150, 120, seeded(15))

    expect(state.streams).toHaveLength(before + RAIN_BURST_COUNT)
    for (const stream of state.streams.slice(before)) {
      expect(stream.burst).toBe(true)
      expect(stream.headY).toBeLessThanOrEqual(120)
      expect(stream.headY).toBeGreaterThanOrEqual(120 - RAIN_FONT_SIZE)
      expect(stream.baseX).toBeGreaterThanOrEqual(150 - RAIN_BURST_SPREAD)
      expect(stream.baseX).toBeLessThanOrEqual(150 + RAIN_BURST_SPREAD)
    }
  })

  it('caps how many burst streams can be alive at once', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(16))

    for (let index = 0; index < 20; index += 1) {
      spawnRainBurst(state, 150, 120, seeded(17))
    }

    const bursts = state.streams.filter((stream) => stream.burst)
    expect(bursts).toHaveLength(RAIN_BURST_LIMIT)
  })

  it('removes a burst stream once its trail leaves the view', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(18))
    spawnRainBurst(state, 150, 120, seeded(19))
    const burst = state.streams.find((stream) => stream.burst)!
    const before = state.streams.length

    burst.headY = state.height + burst.glyphs.length * state.fontSize + 1
    advanceRain(state, 0, null, seeded(20))

    expect(state.streams).toHaveLength(before - 1)
    expect(state.streams.includes(burst)).toBe(false)
  })
})

describe('advanceRain', () => {
  it('falls straight down without moving any glyph sideways', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(2))
    const stream = state.streams[0]!
    const before = stream.headY

    advanceRain(state, 0.05, null, seeded(3))

    expect(stream.headY).toBeCloseTo(before + stream.vy * 0.05, 5)
    for (const glyph of stream.glyphs) {
      expect(glyph.x).toBe(stream.baseX)
      expect(glyph.vx).toBe(0)
    }
  })

  it('bumps only the glyphs inside the pointer ring', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(4))
    const stream = state.streams[0]!
    stream.glyphs = Array.from({ length: 12 }, () => glyphAt(stream.baseX))
    stream.headY = 120
    stream.fallbackSide = 1

    stepWith(state, 6, pointerAt(stream.baseX, 120))

    expect(stream.glyphs[0]!.x).toBeGreaterThan(stream.baseX)
    // Twelve glyphs span 154px, so the last one is outside the ring.
    expect(stream.glyphs[11]!.x).toBe(stream.baseX)
    expect(stream.glyphs[11]!.vx).toBe(0)
  })

  it('eases the glyph into motion instead of jumping', () => {
    const { state, stream } = singleGlyphState(5)
    const glyph = stream.glyphs[0]!

    advanceRain(state, 0.05, pointerAt(stream.baseX, 120), seeded(10))
    const first = glyph.x - stream.baseX

    advanceRain(state, 0.05, pointerAt(stream.baseX, 120), seeded(11))
    const second = glyph.x - stream.baseX - first

    expect(first).toBeGreaterThan(0)
    expect(second).toBeGreaterThan(first)
    expect(glyph.vx).toBeGreaterThan(0)
  })

  it('gives a lighter glyph more travel than a heavier one', () => {
    const light = singleGlyphState(6)
    light.stream.glyphs[0]!.response = 1.25
    const heavy = singleGlyphState(6)
    heavy.stream.glyphs[0]!.response = 0.75

    stepWith(light.state, 6, pointerAt(light.stream.baseX, 120))
    stepWith(heavy.state, 6, pointerAt(heavy.stream.baseX, 120))

    expect(light.stream.glyphs[0]!.x - light.stream.baseX).toBeGreaterThan(
      heavy.stream.glyphs[0]!.x - heavy.stream.baseX
    )
  })

  it('lets a moving pointer add a wake without reversing the bump', () => {
    const still = singleGlyphState(7)
    const moving = singleGlyphState(7)
    const against = singleGlyphState(7)
    against.stream.glyphs[0]!.x = against.stream.baseX + 30

    stepWith(still.state, 6, pointerAt(still.stream.baseX, 120))
    stepWith(moving.state, 6, pointerAt(moving.stream.baseX, 120, 500))
    // Pointer moves left while the glyph sits to its right: avoidance still wins.
    stepWith(against.state, 6, pointerAt(against.stream.baseX - 10, 120, -500))

    expect(moving.stream.glyphs[0]!.x - moving.stream.baseX).toBeGreaterThan(
      still.stream.glyphs[0]!.x - still.stream.baseX
    )
    expect(against.stream.glyphs[0]!.x).toBeGreaterThan(against.stream.baseX + 30)
  })

  it('stops moving a bumped glyph as soon as the pointer is gone', () => {
    const { state, stream } = singleGlyphState(8)

    stepWith(state, 6, pointerAt(stream.baseX, 120))
    const bumpedX = stream.glyphs[0]!.x
    const bumpedY = stream.headY
    expect(bumpedX).toBeGreaterThan(stream.baseX)

    stepWith(state, 10, null)

    expect(stream.glyphs[0]!.x).toBe(bumpedX)
    expect(stream.glyphs[0]!.vx).toBe(0)
    expect(stream.headY).toBeGreaterThan(bumpedY)
  })

  it('picks a stable fallback side when the cursor is exactly centered', () => {
    const { state, stream } = singleGlyphState(9)
    stream.fallbackSide = -1

    stepWith(state, 6, pointerAt(stream.baseX, 120))

    expect(stream.glyphs[0]!.x).toBeLessThan(stream.baseX)
  })

  it('leaves glyphs alone outside the pointer radius', () => {
    const { state, stream } = singleGlyphState(10)

    stepWith(state, 6, pointerAt(stream.baseX + RAIN_RADIUS + 1, 120))

    expect(stream.glyphs[0]!.x).toBe(stream.baseX)
    expect(stream.glyphs[0]!.vx).toBe(0)
  })

  it('resets bumped offsets and velocity when a stream recycles', () => {
    const state = createRainState(120, 300, RAIN_FONT_SIZE, seeded(12))
    const stream = state.streams[0]!
    stream.glyphs[0]!.x = stream.baseX + 40
    stream.glyphs[0]!.vx = 120
    stream.headY = state.height + stream.glyphs.length * state.fontSize + 1

    advanceRain(state, 0, null, seeded(13))

    expect(stream.headY).toBeLessThan(0)
    for (const glyph of stream.glyphs) {
      expect(glyph.x).toBe(stream.baseX)
      expect(glyph.vx).toBe(0)
    }
  })
})
