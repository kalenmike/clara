/** The falling streams behind the Space start view. */

export type RainGlyph = {
  /** World x in CSS pixels; changes only once the pointer has hit this glyph. */
  x: number
  /** How far a hit has moved this glyph from its place in the trail, down positive. */
  dy: number
  /** Momentum left from a hit, on top of the stream's own fall, in px/s. */
  vx: number
  vy: number
  glyph: string
  /** The side chosen for the current contact, or 0 while untouched. */
  bumpSide: -1 | 0 | 1
  /** How readily this glyph answers the pointer; each character has a weight. */
  response: number
  /**
   * Poured glyphs wait unseen until they reach the pour point, and the pointer
   * that poured them cannot hit them until they have fallen clear of it.
   */
  phase: 'waiting' | 'sheltered' | 'free'
}

type RainStream = {
  /** The column this streak falls in. */
  baseX: number
  /** Head y in CSS pixels. */
  headY: number
  /** Downward speed in CSS pixels per second; never negative. */
  vy: number
  /** The speed gravity brings this stream to; poured streams start slower. */
  terminalVy: number
  /** Where a poured stream comes out; unused for the falling field. */
  originY: number
  /** Head at index 0, then the tail. Each glyph keeps its own x. */
  glyphs: RainGlyph[]
  glyphTimer: number
  brightness: number
  /** Draw this stream in the secondary accent instead of the primary. */
  accent: boolean
  /** The side used when a glyph is exactly centered on the pointer. */
  fallbackSide: -1 | 1
  /** A one-shot stream poured by the pointer; removed once it leaves the view. */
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
  /** Where the pointer was a step ago, so a fast swipe hits its whole path. */
  fromX: number
  fromY: number
  /** Smoothed pointer velocity in px/s, passed on to the glyphs it hits. */
  vx: number
  vy: number
}

export const RAIN_FONT_SIZE = 14
/** Two streams per former column: the start view needs a little more rain. */
export const RAIN_COLUMN_WIDTH = RAIN_FONT_SIZE / 2
/** How close the pointer must come to touch a glyph. */
export const RAIN_RADIUS = 48
/** How quickly contact passes on velocity, per second at the pointer itself. */
const HIT_RATE = 34
/** The share of the pointer's velocity a hit glyph takes on. */
const HIT_CARRY = 0.42
/** Speed away from the pointer's path, and its share of the pointer speed. */
const HIT_SPLASH = 40
const HIT_SPLASH_CARRY = 0.2
/** Sideways slip around the pointer, as a share of the pointer speed. */
const HIT_CURL = 0.12
const HIT_MAX_SPEED = 620
/** Pointer speed at which a touch counts fully as a swipe instead of a rest. */
const SWIPE_SPEED = 160
/** Rain landing on a resting pointer slides off at this speed, slowed a little. */
const SLIDE_SPEED = 95
const SLIDE_SLOWDOWN = 14
/** Drag per second; the vertical one is stronger, so gravity wins first. */
const DRAG_X = 2.1
const DRAG_Y = 3
/** Below this speed leftover momentum is invisible, so drop it. */
const MIN_SPEED = 0.5
export const RAIN_SPEED_MIN = 26
export const RAIN_SPEED_MAX = 74
export const RAIN_TRAIL_MIN = 5
export const RAIN_TRAIL_MAX = 15
/** Streams poured by one click, and the most poured streams kept at once. */
export const RAIN_BURST_COUNT = 4
export const RAIN_BURST_LIMIT = 64
/** How far from the pointer a poured stream starts, in CSS pixels. */
export const RAIN_BURST_SPREAD = 8
/** Holding the button starts pouring after a moment, at a steady rate. */
export const RAIN_POUR_DELAY = 0.25
export const RAIN_POUR_INTERVAL = 1 / 7
/** Poured rain starts slowly, fans out a little, and speeds up as it falls. */
const POUR_START_SPEED = 45
const POUR_SPEED_MIN = 120
const POUR_SPEED_MAX = 200
const POUR_GRAVITY = 1.6
const POUR_FAN = 55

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
 * Pour a handful of fresh streams out of the click point. They are removed
 * once their whole trail has left the view, so clicks add rain without
 * permanently thickening the field. A settled burst has already come out, for
 * a still frame that no animation will finish.
 */
export function spawnRainBurst(
  state: RainState,
  x: number,
  y: number,
  random: () => number = Math.random,
  settled = false
): void {
  for (let index = 0; index < RAIN_BURST_COUNT; index += 1) {
    pourStream(state, x, y, random, settled)
  }
}

/** A held pointer that keeps pouring, and the time until its next stream. */
export type RainPour = {
  x: number
  y: number
  wait: number
}

export function pourRain(
  state: RainState,
  pour: RainPour,
  dtSeconds: number,
  random: () => number = Math.random
): void {
  pour.wait -= Math.max(0, dtSeconds)
  while (pour.wait <= 0) {
    pourStream(state, pour.x, pour.y, random)
    pour.wait += RAIN_POUR_INTERVAL
  }
}

function pourStream(
  state: RainState,
  x: number,
  y: number,
  random: () => number,
  settled = false
): void {
  const active = state.streams.reduce((count, stream) => count + (stream.burst ? 1 : 0), 0)
  if (active >= RAIN_BURST_LIMIT) return

  const baseX = x + (random() - 0.5) * RAIN_BURST_SPREAD * 2
  // Stagger the heads so the streams do not come out in one row.
  const stream = createStream(baseX, y - random() * state.fontSize * 3, random)
  const fan = (random() - 0.5) * POUR_FAN * 2
  stream.burst = true
  stream.brightness = 0.7 + random() * 0.3
  stream.originY = y
  stream.vy = POUR_START_SPEED
  stream.terminalVy = POUR_SPEED_MIN + random() * (POUR_SPEED_MAX - POUR_SPEED_MIN)
  if (settled) stream.headY += (stream.glyphs.length + 3) * state.fontSize

  for (const glyph of stream.glyphs) {
    if (settled) {
      glyph.x += fan / DRAG_X
    } else {
      glyph.phase = 'waiting'
      glyph.vx = fan
    }
  }
  state.streams.push(stream)
}

function createStream(baseX: number, headY: number, random: () => number): RainStream {
  const trailLength = RAIN_TRAIL_MIN + Math.floor(random() * (RAIN_TRAIL_MAX - RAIN_TRAIL_MIN + 1))
  const glyphs: RainGlyph[] = []
  for (let index = 0; index < trailLength; index += 1) {
    glyphs.push({
      x: baseX,
      dy: 0,
      vx: 0,
      vy: 0,
      glyph: randomGlyph(random),
      bumpSide: 0,
      response: 0.75 + random() * 0.5,
      phase: 'free',
    })
  }

  const vy = RAIN_SPEED_MIN + random() * (RAIN_SPEED_MAX - RAIN_SPEED_MIN)
  return {
    baseX,
    headY,
    vy,
    terminalVy: vy,
    originY: 0,
    glyphs,
    glyphTimer: random() * 0.16,
    brightness: 0.45 + random() * 0.55,
    accent: random() < 0.18,
    fallbackSide: random() < 0.5 ? -1 : 1,
    burst: false,
  }
}

/**
 * Advance every stream straight down. Only glyphs the pointer touches are
 * knocked away: they keep their momentum, lose it to drag, and then fall
 * straight again from where they ended up. Rain that is still on its way down
 * is not affected.
 */
export function advanceRain(
  state: RainState,
  dtSeconds: number,
  pointer: RainPointer | null = null,
  random: () => number = Math.random
): void {
  const step = Math.max(0, dtSeconds)
  const contact = pointer && pointer.strength > 0 ? pointer : null
  const dragX = Math.exp(-DRAG_X * step)
  const dragY = Math.exp(-DRAG_Y * step)
  const gravity = 1 - Math.exp(-POUR_GRAVITY * step)

  // Walk backwards so a spent burst stream can be removed in place.
  for (let streamIndex = state.streams.length - 1; streamIndex >= 0; streamIndex -= 1) {
    const stream = state.streams[streamIndex]
    if (!stream) continue

    stream.vy += (stream.terminalVy - stream.vy) * gravity
    stream.headY += stream.vy * step
    let inView = false

    for (let index = 0; index < stream.glyphs.length; index += 1) {
      const glyph = stream.glyphs[index]
      if (!glyph) continue

      const restY = stream.headY - index * state.fontSize
      if (glyph.phase === 'waiting') {
        inView = true
        if (restY < stream.originY) continue
        glyph.phase = 'sheltered'
      }
      if (glyph.phase === 'sheltered' && restY >= stream.originY + RAIN_RADIUS) glyph.phase = 'free'

      const touched =
        contact !== null &&
        glyph.phase === 'free' &&
        hitGlyph(glyph, restY + glyph.dy, contact, step, stream)
      if (!touched) glyph.bumpSide = 0

      if (glyph.vx !== 0 || glyph.vy !== 0) {
        glyph.x += glyph.vx * step
        glyph.dy += glyph.vy * step
        glyph.vx = settle(glyph.vx * dragX)
        glyph.vy = settle(glyph.vy * dragY)
      }
      if (restY + glyph.dy <= state.height) inView = true
    }

    stream.glyphTimer -= step
    while (stream.glyphTimer <= 0) {
      mutateGlyph(stream, random)
      stream.glyphTimer += 0.07 + random() * 0.13
    }

    // Recycle only once every glyph, including knocked ones, has left the view.
    if (!inView) {
      if (stream.burst) state.streams.splice(streamIndex, 1)
      else resetStream(stream, state, random)
    }
  }
}

function settle(speed: number): number {
  return Math.abs(speed) < MIN_SPEED ? 0 : speed
}

/** Knock a glyph if the pointer touched it during this step. */
function hitGlyph(
  glyph: RainGlyph,
  y: number,
  pointer: RainPointer,
  dtSeconds: number,
  stream: RainStream
): boolean {
  // Most glyphs are nowhere near the path, so rule them out cheaply first.
  if (
    glyph.x < Math.min(pointer.x, pointer.fromX) - RAIN_RADIUS ||
    glyph.x > Math.max(pointer.x, pointer.fromX) + RAIN_RADIUS ||
    y < Math.min(pointer.y, pointer.fromY) - RAIN_RADIUS ||
    y > Math.max(pointer.y, pointer.fromY) + RAIN_RADIUS
  ) {
    return false
  }

  const pathX = pointer.x - pointer.fromX
  const pathY = pointer.y - pointer.fromY
  const pathSquared = pathX * pathX + pathY * pathY
  const along =
    pathSquared === 0
      ? 1
      : ((glyph.x - pointer.fromX) * pathX + (y - pointer.fromY) * pathY) / pathSquared
  const nearest = Math.max(0, Math.min(1, along))
  const dx = glyph.x - (pointer.fromX + pathX * nearest)
  const dy = y - (pointer.fromY + pathY * nearest)
  const distance = Math.hypot(dx, dy)
  if (distance >= RAIN_RADIUS) return false

  // Keep the side already chosen while nearly centered, so the glyph slides
  // off the pointer instead of jittering across the centerline.
  if (dx > 4) glyph.bumpSide = 1
  else if (dx < -4) glyph.bumpSide = -1
  else if (glyph.bumpSide === 0) glyph.bumpSide = stream.fallbackSide
  const side = glyph.bumpSide

  const edge = 1 - distance / RAIN_RADIUS
  const grip = edge * edge * (3 - 2 * edge) * pointer.strength
  const speed = Math.hypot(pointer.vx, pointer.vy)
  const swipe = Math.min(1, speed / SWIPE_SPEED)

  // A swipe throws the glyph along with the pointer and out of its path, with
  // some slip around it; a resting pointer only makes it slide off.
  const outX = distance > 1 ? dx / distance : side
  const outY = distance > 1 ? dy / distance : 0
  const splash = HIT_SPLASH + speed * HIT_SPLASH_CARRY
  const curl = speed * HIT_CURL * side
  const throwX = pointer.vx * HIT_CARRY + outX * splash - outY * curl
  const throwY = pointer.vy * HIT_CARRY + outY * splash + outX * curl
  let targetX = (side * SLIDE_SPEED * (1 - swipe) + throwX * swipe) * glyph.response
  let targetY = (-SLIDE_SLOWDOWN * (1 - swipe) + throwY * swipe) * glyph.response
  const limit = Math.min(1, HIT_MAX_SPEED / Math.max(1, Math.hypot(targetX, targetY)))
  targetX *= limit
  targetY *= limit

  const ease = 1 - Math.exp(-HIT_RATE * grip * dtSeconds)
  glyph.vx += (targetX - glyph.vx) * ease
  glyph.vy += (targetY - glyph.vy) * ease
  return true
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
