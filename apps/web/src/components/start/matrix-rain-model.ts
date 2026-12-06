/** The falling streams behind the Space start view. */

export type RainGlyph = {
  /** World x in CSS pixels; moves only while the pointer bumps this glyph. */
  x: number
  glyph: string
  /** The side chosen for the current bump, or 0 while outside the ring. */
  bumpSide: -1 | 0 | 1
}

export type RainStream = {
  /** The column this streak falls in. */
  baseX: number
  /** Head y in CSS pixels. */
  headY: number
  /** Downward speed in CSS pixels per second; never negative. */
  vy: number
  /** Head at index 0, then the tail. Each glyph keeps its own x. */
  glyphs: RainGlyph[]
  glyphTimer: number
  brightness: number
  /** Draw this stream in the secondary accent instead of the primary. */
  accent: boolean
  /** The side used when a glyph is exactly centered on the pointer. */
  fallbackSide: -1 | 1
}

export type RainState = {
  width: number
  height: number
  fontSize: number
  streams: RainStream[]
}

/** A smoothed pointer in canvas coordinates, with its current influence. */
export type RainPointer = {
  x: number
  y: number
  /** Eases from 0 to 1 while the pointer is inside and back to 0 on leave. */
  strength: number
}

export const RAIN_FONT_SIZE = 14
/** Two streams per former column: the start view needs a little more rain. */
export const RAIN_COLUMN_WIDTH = RAIN_FONT_SIZE / 2
export const RAIN_RADIUS = 80
export const RAIN_BUMP_SPEED = 280
export const RAIN_SPEED_MIN = 26
export const RAIN_SPEED_MAX = 74
export const RAIN_TRAIL_MIN = 5
export const RAIN_TRAIL_MAX = 15

/** Printable ASCII only: a CJK fallback is not guaranteed on every platform. */
export const RAIN_GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+=<>[]{}/*-!?%&'

/** Build one screen's worth of streams with the heads already on it. */
export function createRainState(
  width: number,
  height: number,
  fontSize = RAIN_FONT_SIZE,
  random: () => number = Math.random
): RainState {
  const columns = Math.max(1, Math.ceil(width / RAIN_COLUMN_WIDTH))
  const streams: RainStream[] = []
  for (let column = 0; column < columns; column += 1) {
    streams.push(createStream(column * RAIN_COLUMN_WIDTH, random() * height, random))
  }
  return { width, height, fontSize, streams }
}

function createStream(baseX: number, headY: number, random: () => number): RainStream {
  const trailLength = RAIN_TRAIL_MIN + Math.floor(random() * (RAIN_TRAIL_MAX - RAIN_TRAIL_MIN + 1))
  const glyphs: RainGlyph[] = []
  for (let index = 0; index < trailLength; index += 1) {
    glyphs.push({ x: baseX, glyph: randomGlyph(random), bumpSide: 0 })
  }

  return {
    baseX,
    headY,
    vy: RAIN_SPEED_MIN + random() * (RAIN_SPEED_MAX - RAIN_SPEED_MIN),
    glyphs,
    glyphTimer: random() * 0.16,
    brightness: 0.45 + random() * 0.55,
    accent: random() < 0.18,
    fallbackSide: random() < 0.5 ? -1 : 1,
  }
}

/**
 * Advance every stream straight down. Only the individual glyphs inside the
 * pointer ring are bumped sideways; once a glyph leaves the ring it keeps its
 * new x and continues straight down.
 */
export function advanceRain(
  state: RainState,
  dtSeconds: number,
  pointer: RainPointer | null = null,
  random: () => number = Math.random
): void {
  const step = Math.max(0, dtSeconds)

  for (const stream of state.streams) {
    stream.headY += stream.vy * step

    for (let index = 0; index < stream.glyphs.length; index += 1) {
      const glyph = stream.glyphs[index]
      if (!glyph) continue
      const worldY = stream.headY - index * state.fontSize
      bumpGlyph(glyph, worldY, pointer, step, stream.fallbackSide)
    }

    stream.glyphTimer -= step
    while (stream.glyphTimer <= 0) {
      mutateGlyph(stream, random)
      stream.glyphTimer += 0.07 + random() * 0.13
    }

    // Recycle only once the whole trail, not just the head, has left the view.
    if (stream.headY - stream.glyphs.length * state.fontSize > state.height) {
      resetStream(stream, state, random)
    }
  }
}

function bumpGlyph(
  glyph: RainGlyph,
  worldY: number,
  pointer: RainPointer | null,
  dtSeconds: number,
  fallbackSide: -1 | 1
): void {
  if (!pointer || pointer.strength <= 0) {
    glyph.bumpSide = 0
    return
  }

  const dx = glyph.x - pointer.x
  const dy = worldY - pointer.y
  const distance = Math.hypot(dx, dy)
  if (distance >= RAIN_RADIUS) {
    glyph.bumpSide = 0
    return
  }

  // Stay on the side already chosen while nearly centered, so the glyph
  // slides around the pointer instead of jittering across the centerline.
  let side: -1 | 1
  if (dx > 4) side = 1
  else if (dx < -4) side = -1
  else side = glyph.bumpSide || fallbackSide
  glyph.bumpSide = side

  const falloff = 1 - distance / RAIN_RADIUS
  glyph.x += side * RAIN_BUMP_SPEED * falloff * falloff * pointer.strength * dtSeconds
}

function mutateGlyph(stream: RainStream, random: () => number): void {
  const index = Math.min(stream.glyphs.length - 1, Math.floor(random() * stream.glyphs.length))
  const glyph = stream.glyphs[index]
  if (glyph) glyph.glyph = randomGlyph(random)
}

function resetStream(stream: RainStream, state: RainState, random: () => number): void {
  const fresh = createStream(stream.baseX, -state.fontSize - random() * state.height * 0.25, random)
  Object.assign(stream, fresh)
}

function randomGlyph(random: () => number): string {
  return RAIN_GLYPHS[Math.floor(random() * RAIN_GLYPHS.length)] ?? '0'
}
