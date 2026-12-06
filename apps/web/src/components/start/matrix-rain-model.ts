/** The falling columns behind the Space start view. */

export type RainDrop = {
  /** Column x in CSS pixels. */
  x: number
  /** Head y in CSS pixels. */
  y: number
  /** Head speed in CSS pixels per second. */
  speed: number
  /** Glyphs including the head at index 0. */
  trail: number
  /** Head first, then the tail. */
  glyphs: string[]
  /** Seconds until the next glyph mutation. */
  glyphTimer: number
  /** Per-column opacity multiplier, so the wall does not pulse in unison. */
  brightness: number
  /** Draw this column in the secondary accent instead of the primary. */
  accent: boolean
}

export type RainState = {
  width: number
  height: number
  fontSize: number
  drops: RainDrop[]
}

/** A smoothed pointer in canvas coordinates, with its current influence. */
export type RainPointer = {
  x: number
  y: number
  /** Eases from 0 to 1 while the pointer is inside and back to 0 on leave. */
  strength: number
}

export const RAIN_FONT_SIZE = 14
export const RAIN_RADIUS = 140
export const RAIN_PUSH = 34
export const RAIN_SPEED_MIN = 26
export const RAIN_SPEED_MAX = 74
export const RAIN_TRAIL_MIN = 5
export const RAIN_TRAIL_MAX = 15

/** Printable ASCII only: a CJK fallback is not guaranteed on every platform. */
export const RAIN_GLYPHS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+=<>[]{}/*-!?%&'

/** Build one screen's worth of columns with the head already somewhere on it. */
export function createRainState(
  width: number,
  height: number,
  fontSize = RAIN_FONT_SIZE,
  random: () => number = Math.random
): RainState {
  const columns = Math.max(1, Math.ceil(width / fontSize))
  const drops: RainDrop[] = []
  for (let column = 0; column < columns; column += 1) {
    drops.push(createDrop(column * fontSize, random, random() * height))
  }
  return { width, height, fontSize, drops }
}

function createDrop(x: number, random: () => number, y: number): RainDrop {
  const trail = RAIN_TRAIL_MIN + Math.floor(random() * (RAIN_TRAIL_MAX - RAIN_TRAIL_MIN + 1))
  const glyphs = Array.from({ length: trail }, () => randomGlyph(random))
  return {
    x,
    y,
    speed: RAIN_SPEED_MIN + random() * (RAIN_SPEED_MAX - RAIN_SPEED_MIN),
    trail,
    glyphs,
    glyphTimer: random() * 0.16,
    brightness: 0.45 + random() * 0.55,
    accent: random() < 0.18,
  }
}

/** Advance every column by `dtSeconds`, mutating glyphs and recycling columns. */
export function advanceRain(
  state: RainState,
  dtSeconds: number,
  random: () => number = Math.random
): void {
  const step = Math.max(0, dtSeconds)

  for (const drop of state.drops) {
    drop.y += drop.speed * step
    drop.glyphTimer -= step

    while (drop.glyphTimer <= 0) {
      const index = Math.min(drop.trail - 1, Math.floor(random() * drop.trail))
      drop.glyphs[index] = randomGlyph(random)
      drop.glyphTimer += 0.07 + random() * 0.13
    }

    // Recycle only once the whole trail, not just the head, has left the view.
    if (drop.y - drop.trail * state.fontSize > state.height) {
      resetDrop(drop, state, random)
    }
  }
}

function resetDrop(drop: RainDrop, state: RainState, random: () => number): void {
  const fresh = createDrop(drop.x, random, -state.fontSize - random() * state.height * 0.3)
  drop.y = fresh.y
  drop.speed = fresh.speed
  drop.trail = fresh.trail
  drop.glyphs = fresh.glyphs
  drop.glyphTimer = fresh.glyphTimer
  drop.brightness = fresh.brightness
  drop.accent = fresh.accent
}

function randomGlyph(random: () => number): string {
  return RAIN_GLYPHS[Math.floor(random() * RAIN_GLYPHS.length)] ?? '0'
}

/**
 * Push one glyph away from the pointer with a quadratic falloff, so the wall
 * bends into a soft wake around the cursor instead of a hard hole.
 */
export function displaceGlyph(
  x: number,
  y: number,
  pointer: RainPointer | null,
  radius = RAIN_RADIUS,
  strength = RAIN_PUSH
): { x: number; y: number } {
  if (!pointer || pointer.strength <= 0) return { x, y }

  const dx = x - pointer.x
  const dy = y - pointer.y
  const distanceSq = dx * dx + dy * dy
  if (distanceSq >= radius * radius) return { x, y }

  const distance = Math.sqrt(distanceSq)
  if (distance < 0.001) return { x: x + strength * pointer.strength, y }

  const falloff = 1 - distance / radius
  const push = falloff * falloff * strength * pointer.strength
  return {
    x: x + (dx / distance) * push,
    y: y + (dy / distance) * push * 0.7,
  }
}
