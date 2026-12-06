/** The falling streams behind the Space start view. */

export type RainPoint = {
  x: number
  y: number
  glyph: string
}

export type RainStream = {
  /** Head position in CSS pixels. */
  headX: number
  headY: number
  headGlyph: string
  /** Lateral drift in CSS pixels per second; kept after a deflection. */
  vx: number
  /** Downward speed in CSS pixels per second; never negative. */
  vy: number
  /** Sampled path behind the head, newest first. */
  trail: RainPoint[]
  trailLength: number
  /** Distance traveled since the last trail sample. */
  trailDistance: number
  glyphTimer: number
  brightness: number
  /** Draw this stream in the secondary accent instead of the primary. */
  accent: boolean
  /** The side used while the head is centered on the pointer. */
  fallbackSide: -1 | 1
  /** The side chosen for the current deflection, or 0 while outside. */
  deflectSide: -1 | 0 | 1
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
export const RAIN_RADIUS = 150
export const RAIN_DEFLECT_ACCELERATION = 520
export const RAIN_MAX_DRIFT = 120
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
    streams.push(createStream(column * RAIN_COLUMN_WIDTH, random() * height, fontSize, random))
  }
  return { width, height, fontSize, streams }
}

function createStream(
  headX: number,
  headY: number,
  fontSize: number,
  random: () => number
): RainStream {
  const trailLength = RAIN_TRAIL_MIN + Math.floor(random() * (RAIN_TRAIL_MAX - RAIN_TRAIL_MIN + 1))
  const trail: RainPoint[] = []
  for (let index = 0; index < trailLength; index += 1) {
    trail.push({
      x: headX,
      y: headY - (index + 1) * fontSize,
      glyph: randomGlyph(random),
    })
  }

  return {
    headX,
    headY,
    headGlyph: randomGlyph(random),
    vx: 0,
    vy: RAIN_SPEED_MIN + random() * (RAIN_SPEED_MAX - RAIN_SPEED_MIN),
    trail,
    trailLength,
    trailDistance: 0,
    glyphTimer: random() * 0.16,
    brightness: 0.45 + random() * 0.55,
    accent: random() < 0.18,
    fallbackSide: random() < 0.5 ? -1 : 1,
    deflectSide: 0,
  }
}

/**
 * Advance every stream by `dtSeconds`. The pointer nudges the head sideways,
 * and the new lateral velocity survives after the pointer is gone, so the
 * stream keeps its deflected heading while it continues to fall.
 */
export function advanceRain(
  state: RainState,
  dtSeconds: number,
  pointer: RainPointer | null = null,
  random: () => number = Math.random
): void {
  const step = Math.max(0, dtSeconds)

  for (const stream of state.streams) {
    deflectStream(stream, pointer, step)

    const dx = stream.vx * step
    const dy = stream.vy * step
    stream.headX += dx
    stream.headY += dy
    stream.trailDistance += Math.hypot(dx, dy)

    while (stream.trailDistance >= state.fontSize) {
      stream.trailDistance -= state.fontSize
      stream.trail.unshift(sampleTrailPoint(stream, state.fontSize, random))
      if (stream.trail.length > stream.trailLength) stream.trail.pop()
    }

    stream.glyphTimer -= step
    while (stream.glyphTimer <= 0) {
      mutateGlyph(stream, random)
      stream.glyphTimer += 0.07 + random() * 0.13
    }

    const span = stream.trailLength * state.fontSize
    if (
      stream.headY - span > state.height ||
      stream.headX < -span ||
      stream.headX > state.width + span
    ) {
      resetStream(stream, state, random)
    }
  }
}

function deflectStream(stream: RainStream, pointer: RainPointer | null, dtSeconds: number): void {
  if (!pointer || pointer.strength <= 0) {
    stream.deflectSide = 0
    return
  }

  const dx = stream.headX - pointer.x
  const dy = stream.headY - pointer.y
  const distance = Math.hypot(dx, dy)
  if (distance >= RAIN_RADIUS) {
    stream.deflectSide = 0
    return
  }

  // Stay on the side already chosen while the head is nearly centered, so it
  // slides around the pointer instead of jittering across the centerline.
  let side: -1 | 1
  if (dx > 4) side = 1
  else if (dx < -4) side = -1
  else side = stream.deflectSide || stream.fallbackSide
  stream.deflectSide = side

  const falloff = 1 - distance / RAIN_RADIUS
  stream.vx += side * RAIN_DEFLECT_ACCELERATION * falloff * falloff * pointer.strength * dtSeconds
  // Sideways drift never overtakes the fall: the stream stays recognizably rain.
  const maxDrift = Math.min(RAIN_MAX_DRIFT, stream.vy)
  stream.vx = Math.max(-maxDrift, Math.min(maxDrift, stream.vx))
}

function sampleTrailPoint(stream: RainStream, step: number, random: () => number): RainPoint {
  const speed = Math.hypot(stream.vx, stream.vy) || 1
  return {
    x: stream.headX - (stream.vx / speed) * step,
    y: stream.headY - (stream.vy / speed) * step,
    glyph: randomGlyph(random),
  }
}

function mutateGlyph(stream: RainStream, random: () => number): void {
  if (random() < 0.2) {
    stream.headGlyph = randomGlyph(random)
    return
  }
  const index = Math.min(stream.trail.length - 1, Math.floor(random() * stream.trail.length))
  const point = stream.trail[index]
  if (point) point.glyph = randomGlyph(random)
}

function resetStream(stream: RainStream, state: RainState, random: () => number): void {
  const fresh = createStream(
    random() * state.width,
    -state.fontSize - random() * state.height * 0.25,
    state.fontSize,
    random
  )
  Object.assign(stream, fresh)
}

function randomGlyph(random: () => number): string {
  return RAIN_GLYPHS[Math.floor(random() * RAIN_GLYPHS.length)] ?? '0'
}
