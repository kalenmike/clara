import { describe, expect, it } from 'vitest'
import {
  advanceRain,
  createRainState,
  pourRain,
  RAIN_BURST_COUNT,
  RAIN_BURST_LIMIT,
  RAIN_BURST_SPREAD,
  RAIN_COLUMN_WIDTH,
  RAIN_FONT_SIZE,
  RAIN_GLYPHS,
  RAIN_POUR_DELAY,
  RAIN_POUR_INTERVAL,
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
  return { x, dy: 0, vx: 0, vy: 0, glyph: '0', bumpSide: 0, response, phase: 'free' }
}

function pointerAt(x: number, y: number): RainPointer {
  return { x, y, fromX: x, fromY: y, strength: 1, vx: 0, vy: 0 }
}

/** A pointer that crossed the given path within one 0.05s step. */
function swipe(fromX: number, fromY: number, x: number, y: number): RainPointer {
  return { x, y, fromX, fromY, strength: 1, vx: (x - fromX) / 0.05, vy: (y - fromY) / 0.05 }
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
        expect(glyph.dy).toBe(0)
        expect(glyph.vx).toBe(0)
        expect(glyph.vy).toBe(0)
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
      expect(stream.headY).toBeGreaterThanOrEqual(120 - RAIN_FONT_SIZE * 3)
      expect(stream.baseX).toBeGreaterThanOrEqual(150 - RAIN_BURST_SPREAD)
      expect(stream.baseX).toBeLessThanOrEqual(150 + RAIN_BURST_SPREAD)
    }
  })

  it('caps how many burst streams can be alive at once', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(16))

    for (let index = 0; index < RAIN_BURST_LIMIT; index += 1) {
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

    for (const glyph of burst.glyphs) glyph.phase = 'free'
    burst.headY = state.height + burst.glyphs.length * state.fontSize + 1
    advanceRain(state, 0, null, seeded(20))

    expect(state.streams).toHaveLength(before - 1)
    expect(state.streams.includes(burst)).toBe(false)
  })

  it('falls out of a resting pointer instead of being pushed aside', () => {
    const state = createRainState(300, 2000, RAIN_FONT_SIZE, seeded(22))
    state.streams = []
    spawnRainBurst(state, 150, 120, seeded(23))
    const glyphs = state.streams.flatMap((stream) => stream.glyphs)

    for (let index = 0; index < 120; index += 1) {
      const before = state.streams.map((stream) => stream.headY)
      advanceRain(state, 1 / 60, pointerAt(150, 120), seeded(index))

      state.streams.forEach((stream, order) => {
        expect(stream.headY).toBeGreaterThan(before[order]!)
        stream.glyphs.forEach((glyph, place) => {
          // A glyph is hidden exactly while it is still above the pour point.
          const y = stream.headY - place * RAIN_FONT_SIZE
          expect(glyph.phase === 'waiting').toBe(y < 120)
          expect(glyph.dy).toBe(0)
        })
      })
    }

    expect(glyphs.every((glyph) => Math.abs(glyph.x - 150) < 40)).toBe(true)
    expect(glyphs.some((glyph) => glyph.phase === 'free')).toBe(true)
    for (const stream of state.streams) expect(stream.vy).toBeGreaterThan(RAIN_SPEED_MAX)
  })

  it('can be knocked away once it has fallen clear', () => {
    const state = createRainState(300, 2000, RAIN_FONT_SIZE, seeded(24))
    state.streams = []
    spawnRainBurst(state, 150, 120, seeded(25))
    stepWith(state, 40, pointerAt(150, 120))
    const stream = state.streams[0]!

    advanceRain(state, 0.05, swipe(110, stream.headY + 8, 160, stream.headY + 8), seeded(26))

    expect(stream.glyphs[0]!.vx).toBeGreaterThan(100)
  })

  it('shows a settled burst in full below the click for a still frame', () => {
    const state = createRainState(300, 2000, RAIN_FONT_SIZE, seeded(27))
    state.streams = []

    spawnRainBurst(state, 150, 120, seeded(28), true)

    for (const stream of state.streams) {
      const tail = stream.headY - (stream.glyphs.length - 1) * RAIN_FONT_SIZE
      expect(tail).toBeGreaterThanOrEqual(120)
      expect(stream.glyphs.every((glyph) => glyph.phase === 'free')).toBe(true)
    }
  })
})

describe('pourRain', () => {
  it('pours at a steady rate from wherever the held pointer is', () => {
    const state = createRainState(600, 400, RAIN_FONT_SIZE, seeded(29))
    state.streams = []
    const pour = { x: 100, y: 50, wait: RAIN_POUR_DELAY }

    pourRain(state, pour, RAIN_POUR_DELAY / 2, seeded(30))
    expect(state.streams).toHaveLength(0)

    pourRain(state, pour, RAIN_POUR_DELAY / 2, seeded(31))
    expect(state.streams).toHaveLength(1)

    pour.x = 500
    pourRain(state, pour, RAIN_POUR_INTERVAL * 3.5, seeded(32))
    expect(state.streams).toHaveLength(4)
    for (const stream of state.streams.slice(1)) {
      expect(Math.abs(stream.baseX - 500)).toBeLessThanOrEqual(RAIN_BURST_SPREAD)
      expect(stream.originY).toBe(50)
    }
  })

  it('respects the limit during a long hold', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(33))

    pourRain(state, { x: 150, y: 50, wait: 0 }, 60, seeded(34))

    expect(state.streams.filter((stream) => stream.burst)).toHaveLength(RAIN_BURST_LIMIT)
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

  it('touches only the glyphs within reach of a resting pointer', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(4))
    const stream = state.streams[0]!
    stream.glyphs = Array.from({ length: 12 }, () => glyphAt(stream.baseX))
    stream.headY = 120
    stream.fallbackSide = 1

    stepWith(state, 6, pointerAt(stream.baseX, 120))

    expect(stream.glyphs[0]!.x).toBeGreaterThan(stream.baseX)
    // Rain still on its way down is more than a radius above the pointer.
    for (const glyph of stream.glyphs.slice(6)) {
      expect(glyph).toMatchObject({ x: stream.baseX, dy: 0, vx: 0, vy: 0 })
    }
  })

  it('throws a glyph along with the swipe that hits it', () => {
    const right = singleGlyphState(5)
    const up = singleGlyphState(5)
    const x = right.stream.baseX

    advanceRain(right.state, 0.05, swipe(x - 30, 124, x + 10, 124), seeded(10))
    advanceRain(up.state, 0.05, swipe(x, 160, x, 110), seeded(10))

    expect(right.stream.glyphs[0]!.vx).toBeGreaterThan(100)
    expect(up.stream.glyphs[0]!.vy).toBeLessThan(-100)
  })

  it('hits every glyph along a fast swipe, not only where it ends', () => {
    const state = createRainState(700, 400, RAIN_FONT_SIZE, seeded(6))
    for (const stream of state.streams) {
      stream.glyphs = [glyphAt(stream.baseX)]
      stream.headY = 200
    }

    advanceRain(state, 0.05, swipe(50, 200, 650, 200), seeded(7))

    for (const stream of state.streams) {
      if (stream.baseX < 50 || stream.baseX > 650) continue
      expect(stream.glyphs[0]!.vx).toBeGreaterThan(0)
    }
  })

  it('throws a lighter glyph further than a heavier one', () => {
    const light = singleGlyphState(6)
    light.stream.glyphs[0]!.response = 1.25
    const heavy = singleGlyphState(6)
    heavy.stream.glyphs[0]!.response = 0.75

    stepWith(light.state, 6, pointerAt(light.stream.baseX, 120))
    stepWith(heavy.state, 6, pointerAt(heavy.stream.baseX, 120))

    expect(light.stream.glyphs[0]!.x).toBeGreaterThan(heavy.stream.glyphs[0]!.x)
  })

  it('keeps momentum after contact, then falls straight from the new place', () => {
    const { state, stream } = singleGlyphState(8)
    state.height = 10_000
    const glyph = stream.glyphs[0]!
    const x = stream.baseX

    advanceRain(state, 0.05, swipe(x - 30, 124, x + 10, 124), seeded(10))
    const thrown = { x: glyph.x, vx: glyph.vx }
    stepWith(state, 4, null)

    expect(glyph.x).toBeGreaterThan(thrown.x)
    expect(glyph.vx).toBeGreaterThan(0)
    expect(glyph.vx).toBeLessThan(thrown.vx)

    stepWith(state, 100, null)
    const landed = { x: glyph.x, dy: glyph.dy }
    const headY = stream.headY
    expect(glyph).toMatchObject({ vx: 0, vy: 0 })

    stepWith(state, 20, null)
    expect(glyph.x).toBe(landed.x)
    expect(glyph.x).toBeGreaterThan(x)
    expect(glyph.dy).toBe(landed.dy)
    expect(stream.headY).toBeGreaterThan(headY)
  })

  it('leaves no current behind for rain that arrives after a swipe', () => {
    const { state, stream } = singleGlyphState(8)
    stream.headY = 40
    const x = stream.baseX

    advanceRain(state, 0.05, swipe(x - 30, 160, x + 30, 160), seeded(10))
    stepWith(state, 60, null)

    expect(stream.headY).toBeGreaterThan(110)
    expect(stream.glyphs[0]).toMatchObject({ x, dy: 0, vx: 0, vy: 0 })
  })

  it('stays finite through long runs, big steps, and violent swipes', () => {
    const state = createRainState(300, 400, RAIN_FONT_SIZE, seeded(21))

    for (let index = 0; index < 400; index += 1) {
      const flip = index % 2 === 0 ? 1 : -1
      const pointer = swipe(150 - 5000 * flip, 200, 150 + 5000 * flip, 210)
      advanceRain(state, index % 7 === 0 ? 2 : 0.05, pointer, seeded(index))
    }

    for (const glyph of state.streams.flatMap((stream) => stream.glyphs)) {
      expect(Number.isFinite(glyph.x + glyph.dy + glyph.vx + glyph.vy)).toBe(true)
      expect(Math.hypot(glyph.vx, glyph.vy)).toBeLessThan(1000)
    }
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
    stream.glyphs[0]!.dy = -30
    stream.headY = state.height + stream.glyphs.length * state.fontSize + 1

    advanceRain(state, 0, null, seeded(13))

    expect(stream.headY).toBeLessThan(0)
    for (const glyph of stream.glyphs) {
      expect(glyph).toMatchObject({ x: stream.baseX, dy: 0, vx: 0, vy: 0 })
    }
  })

  it('recycles a stream only after its knocked glyphs have left the view', () => {
    const { state, stream } = singleGlyphState(12)
    stream.headY = state.height + 20
    stream.glyphs[0]!.dy = -60

    advanceRain(state, 0, null, seeded(13))
    expect(stream.headY).toBe(state.height + 20)

    stream.glyphs[0]!.dy = 0
    advanceRain(state, 0, null, seeded(13))
    expect(stream.headY).toBeLessThan(0)
  })
})
