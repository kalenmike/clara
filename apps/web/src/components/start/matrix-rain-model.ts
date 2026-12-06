/** The falling streams behind the Space start view. */

export type RainGlyph = {
  /** World x in CSS pixels; moves only while the pointer bumps this glyph. */
  x: number
  /** Lateral velocity while the glyph is inside the pointer ring, px/s. */
  vx: number
  glyph: string
  /** The side chosen for the current bump, or 0 while outside the ring. */
  bumpSide: -1 | 0 | 1
  /** How readily this glyph answers the pointer; each character has a weight. */
  response: number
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
  /** A one-shot stream spawned by a click; removed once it leaves the view. */
  burst: boolean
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
  /** Smoothed horizontal pointer velocity in px/s, used for the wake. */
  vx: number
}

export const RAIN_FONT_SIZE = 14
/** Two streams per former column: the start view needs a little more rain. */
export const RAIN_COLUMN_WIDTH = RAIN_FONT_SIZE / 2
export const RAIN_RADIUS = 96
export const RAIN_FLOW_SPEED = 230
export const RAIN_RESPONSE_RATE = 9
export const RAIN_MAX_LATERAL = 260
export const RAIN_WAKE_FACTOR = 0.22
export const RAIN_MAX_WAKE = 90
export const RAIN_SPEED_MIN = 26
export const RAIN_SPEED_MAX = 74
export const RAIN_TRAIL_MIN = 5
export const RAIN_TRAIL_MAX = 15
/** Streams spawned by one click, and the most burst streams kept at once. */
export const RAIN_BURST_COUNT = 4
export const RAIN_BURST_LIMIT = 24
/** How far a burst spreads to either side of the click, in CSS pixels. */
export const RAIN_BURST_SPREAD = 48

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

/**
 * Drop a handful of fresh streams at the click point. They fall with the
 * others but are removed once their whole trail has left the view, so clicks
 * add rain without permanently thickening the field.
 */
export function spawnRainBurst(
  state: RainState,
  x: number,
  y: number,
  random: () => number = Math.random
): void {
  const active = state.streams.reduce((count, stream) => count + (stream.burst ? 1 : 0), 0)
  const room = RAIN_BURST_LIMIT - active
  if (room <= 0) return

  const count = Math.min(RAIN_BURST_COUNT, room)
  for (let index = 0; index < count; index += 1) {
    const offset = (random() - 0.5) * RAIN_BURST_SPREAD * 2
    const baseX = Math.max(0, Math.min(state.width, x + offset))
    const stream = createStream(baseX, y - random() * state.fontSize, random)
    stream.burst = true
    stream.brightness = 0.7 + random() * 0.3
    state.streams.push(stream)
  }
}

function createStream(
  baseX: number,
  headY: number,
  random: () => number,
  burst = false
): RainStream {
  const trailLength = RAIN_TRAIL_MIN + Math.floor(random() * (RAIN_TRAIL_MAX - RAIN_TRAIL_MIN + 1))
  const glyphs: RainGlyph[] = []
  for (let index = 0; index < trailLength; index += 1) {
    glyphs.push({
      x: baseX,
      vx: 0,
      glyph: randomGlyph(random),
      bumpSide: 0,
      response: 0.75 + random() * 0.5,
    })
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
    burst,
  }
}

/**
 * Advance every stream straight down. Only the individual glyphs inside the
 * pointer ring are bumped, and their lateral velocity eases toward a flow so
 * the push feels fluid. Once a glyph leaves the ring it keeps its new x and
 * continues straight down.
 */
export function advanceRain(
  state: RainState,
  dtSeconds: number,
  pointer: RainPointer | null = null,
  random: () => number = Math.random
): void {
  const step = Math.max(0, dtSeconds)

  // Walk backwards so a spent burst stream can be removed in place.
  for (let streamIndex = state.streams.length - 1; streamIndex >= 0; streamIndex -= 1) {
    const stream = state.streams[streamIndex]
    if (!stream) continue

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
      if (stream.burst) state.streams.splice(streamIndex, 1)
      else resetStream(stream, state, random)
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
    releaseGlyph(glyph)
    return
  }

  const dx = glyph.x - pointer.x
  const dy = worldY - pointer.y
  const distance = Math.hypot(dx, dy)
  if (distance >= RAIN_RADIUS) {
    releaseGlyph(glyph)
    return
  }

  // Stay on the side already chosen while nearly centered, so the glyph
  // slides around the pointer instead of jittering across the centerline.
  let side: -1 | 1
  if (dx > 4) side = 1
  else if (dx < -4) side = -1
  else side = glyph.bumpSide || fallbackSide
  glyph.bumpSide = side

  // Smoothstep to zero at the ring edge, so motion eases in and out.
  const edge = 1 - distance / RAIN_RADIUS
  const influence = edge * edge * (3 - 2 * edge) * pointer.strength * glyph.response

  // A moving cursor drags nearby glyphs with it, but never enough to reverse
  // the avoidance side.
  const wake = Math.max(-RAIN_MAX_WAKE, Math.min(RAIN_MAX_WAKE, pointer.vx * RAIN_WAKE_FACTOR))
  const minimum = side * RAIN_FLOW_SPEED * 0.45 * influence
  let target = side * RAIN_FLOW_SPEED * influence + wake * influence
  target = side > 0 ? Math.max(target, minimum) : Math.min(target, minimum)
  target = Math.max(-RAIN_MAX_LATERAL, Math.min(RAIN_MAX_LATERAL, target))

  const ease = 1 - Math.exp(-RAIN_RESPONSE_RATE * dtSeconds)
  glyph.vx += (target - glyph.vx) * ease
  glyph.vx = Math.max(-RAIN_MAX_LATERAL, Math.min(RAIN_MAX_LATERAL, glyph.vx))
  glyph.x += glyph.vx * dtSeconds
}

function releaseGlyph(glyph: RainGlyph): void {
  glyph.bumpSide = 0
  glyph.vx = 0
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
