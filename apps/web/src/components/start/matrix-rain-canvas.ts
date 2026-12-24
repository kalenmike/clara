import {
  createRainAtlas,
  type RainAtlas,
  type RainColors,
} from '@/components/start/matrix-rain-atlas'
import {
  advanceRain,
  createRainState,
  pourRain,
  RAIN_POUR_DELAY,
  RAIN_FONT_SIZE,
  spawnRainBurst,
  type RainPointer,
  type RainPour,
  type RainState,
} from '@/components/start/matrix-rain-model'
import { createRainRenderer } from '@/components/start/matrix-rain-renderer'
import { canPourRain, canSwipeRain, isOnScrollbar } from '@/components/start/matrix-rain-zones'

export type RainOptions = {
  /** Dimmer, for views whose text sits directly on the rain. */
  ambient: boolean
}

/** The rain is a backdrop: every glyph is drawn at this share of its alpha. */
const RAIN_OPACITY = 0.6
const AMBIENT_OPACITY = 0.32
/** The top and bottom share of the view over which the rain fades out. */
const EDGE_FADE = 0.12
/** Full rate while someone plays with the rain, half rate as a backdrop. */
const ACTIVE_FRAME_MS = 1000 / 60
const IDLE_FRAME_MS = 1000 / 30
/** Display refreshes never land exactly on the interval, so allow some slack. */
const FRAME_SLACK_MS = 4
/** How long after the last pointer move the full rate is kept. */
const ACTIVE_HOLD_MS = 1500
/** How closely the hits track the cursor and its speed, per second. */
const POINTER_FOLLOW_RATE = 32
const POINTER_VELOCITY_RATE = 30

/**
 * Custom properties can alias another token, so resolve them through a probe
 * element instead of reading the raw `--primary` string.
 */
function resolveColors(): RainColors {
  if (typeof document === 'undefined') return { primary: '#a21fd0', accent: '#a21fd0' }

  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  probe.style.color = 'var(--primary, #a21fd0)'
  const primary = getComputedStyle(probe).color || '#a21fd0'
  probe.style.color = 'var(--chart-1, var(--primary, #a21fd0))'
  const accent = getComputedStyle(probe).color || primary
  probe.remove()

  return { primary, accent }
}

/**
 * Owns the canvas animation: falls, pointer wake, theme colors, visibility,
 * and reduced motion. Returns a cleanup for the component effect.
 */
export function mountMatrixRain(canvas: HTMLCanvasElement, { ambient }: RainOptions): () => void {
  const root = canvas.closest<HTMLElement>('[data-rain-root]') ?? canvas
  const opacity = ambient ? AMBIENT_OPACITY : RAIN_OPACITY
  const renderer = createRainRenderer(canvas, () => {
    if (reduced) draw()
  })
  if (!renderer) return () => {}

  let state: RainState | null = null
  let width = 0
  let height = 0
  let dpr = 1
  let atlas: RainAtlas | null = null
  let frame = 0
  let lastTime = 0
  let lastPointerMove = -Infinity
  let disposed = false
  let reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const pointer: RainPointer & { targetX: number; targetY: number; active: boolean } = {
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    fromX: 0,
    fromY: 0,
    strength: 0,
    vx: 0,
    vy: 0,
    active: false,
  }
  let hasPointerPosition = false
  let pour: (RainPour & { pointerId: number }) | null = null

  const draw = () => {
    if (!state || !atlas) return

    renderer.begin()
    const fade = height * EDGE_FADE
    for (const stream of state.streams) {
      for (let index = 0; index < stream.glyphs.length; index += 1) {
        const glyph = stream.glyphs[index]
        if (!glyph || glyph.phase === 'waiting') continue

        const y = stream.headY - index * RAIN_FONT_SIZE + glyph.dy
        if (y < -RAIN_FONT_SIZE || y > height) continue

        const head = index === 0
        const remaining = 1 - index / stream.glyphs.length
        const middle = y + RAIN_FONT_SIZE / 2
        const edge = Math.max(0, Math.min(1, middle / fade, (height - middle) / fade))
        const alpha =
          (head ? 0.62 : 0.4 * remaining * remaining) * stream.brightness * edge * opacity
        if (alpha <= 0.006) continue

        const sprite = atlas.sprite(glyph.glyph, stream.accent, head)
        if (!sprite) continue
        renderer.add(sprite, (glyph.x + RAIN_FONT_SIZE / 2) * dpr, middle * dpr, alpha)
      }
    }

    renderer.end()
  }

  const rebuildAtlas = () => {
    atlas = createRainAtlas(resolveColors(), dpr)
    if (atlas) renderer.setAtlas(atlas)
  }

  const isActive = (time: number) =>
    time - lastPointerMove < ACTIVE_HOLD_MS || !!state?.streams.some((stream) => stream.burst)

  const tick = (time: number) => {
    if (disposed) return
    frame = requestAnimationFrame(tick)

    const interval = isActive(time) ? ACTIVE_FRAME_MS : IDLE_FRAME_MS
    if (lastTime !== 0 && time - lastTime < interval - FRAME_SLACK_MS) return

    const dt = lastTime === 0 ? 0 : Math.min((time - lastTime) / 1000, 0.05)
    lastTime = time

    pointer.fromX = pointer.x
    pointer.fromY = pointer.y

    if (pointer.active) {
      if (!hasPointerPosition) {
        pointer.x = pointer.targetX
        pointer.y = pointer.targetY
        // Entering the rain is not a swipe from wherever the pointer left it.
        pointer.fromX = pointer.x
        pointer.fromY = pointer.y
        pointer.vx = 0
        pointer.vy = 0
        hasPointerPosition = true
      }
      const follow = 1 - Math.exp(-POINTER_FOLLOW_RATE * dt)
      pointer.x += (pointer.targetX - pointer.x) * follow
      pointer.y += (pointer.targetY - pointer.y) * follow
    }
    pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * Math.min(1, dt * 7)

    if (dt > 0) {
      const ease = 1 - Math.exp(-POINTER_VELOCITY_RATE * dt)
      pointer.vx += ((pointer.x - pointer.fromX) / dt - pointer.vx) * ease
      pointer.vy += ((pointer.y - pointer.fromY) / dt - pointer.vy) * ease
    }

    if (state && pour) pourRain(state, pour, dt)
    if (state) advanceRain(state, dt, pointer)
    draw()
  }

  const stop = () => {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
  }

  const start = () => {
    if (disposed || reduced || frame) return
    lastTime = 0
    frame = requestAnimationFrame(tick)
  }

  const measure = () => {
    const rect = canvas.getBoundingClientRect()
    width = Math.max(1, Math.round(rect.width))
    height = Math.max(1, Math.round(rect.height))
    const nextDpr = Math.min(2, window.devicePixelRatio || 1)
    if (!atlas || nextDpr !== dpr) {
      dpr = nextDpr
      rebuildAtlas()
    }
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    // A height change, such as a phone keyboard opening, keeps the rain falling.
    if (state?.width === width) state.height = height
    else state = createRainState(width, height, RAIN_FONT_SIZE)
    // Resizing clears the canvas, so repaint now instead of flashing empty.
    draw()
  }

  /** The event position on the canvas, or null when it is outside. */
  const locate = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    return x < 0 || y < 0 || x > rect.width || y > rect.height ? null : { x, y }
  }

  const release = () => {
    pointer.active = false
    pour = null
  }

  const onPointerMove = (event: PointerEvent) => {
    // Judge the target first: moving over messages must not read layout.
    const point = canSwipeRain(event.target, root) ? locate(event) : null
    if (pour?.pointerId === event.pointerId) {
      if (point) Object.assign(pour, point)
      else pour = null
    }
    if (event.pointerType === 'touch') return

    if (!point) {
      pointer.active = false
      return
    }

    if (!pointer.active) hasPointerPosition = false
    lastPointerMove = performance.now()
    pointer.targetX = point.x
    pointer.targetY = point.y
    pointer.active = true
  }

  const onPointerLeave = (event: PointerEvent) => {
    if (!event.relatedTarget) release()
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !state || !canPourRain(event.target, root)) return
    if (isOnScrollbar(event.target as Element, event.clientX)) return
    const point = locate(event)
    if (!point) return

    spawnRainBurst(state, point.x, point.y, Math.random, reduced)
    if (reduced) draw()
    else pour = { ...point, wait: RAIN_POUR_DELAY, pointerId: event.pointerId }
  }

  const onPointerUp = (event: PointerEvent) => {
    if (pour?.pointerId === event.pointerId) pour = null
  }

  // Pouring must not select the text around it.
  const onSelectStart = (event: Event) => {
    if (pour) event.preventDefault()
  }

  const onDragStart = (event: DragEvent) => {
    event.preventDefault()
  }

  const onVisibilityChange = () => {
    if (document.hidden) {
      release()
      stop()
    } else {
      start()
    }
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const onMotionChange = () => {
    reduced = motion.matches
    if (reduced) {
      release()
      stop()
      draw()
    } else {
      start()
    }
  }

  const themeObserver = new MutationObserver(() => {
    rebuildAtlas()
    if (reduced) draw()
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  })

  const resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(canvas)

  root.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('dragstart', onDragStart)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerout', onPointerLeave)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('blur', release)
  document.addEventListener('selectstart', onSelectStart)
  document.addEventListener('visibilitychange', onVisibilityChange)
  motion.addEventListener('change', onMotionChange)

  measure()
  start()

  return () => {
    disposed = true
    stop()
    renderer.dispose()
    // Release the drawing buffer now instead of at the next garbage collection.
    canvas.width = 1
    canvas.height = 1
    resizeObserver.disconnect()
    themeObserver.disconnect()
    root.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('dragstart', onDragStart)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerout', onPointerLeave)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
    window.removeEventListener('blur', release)
    document.removeEventListener('selectstart', onSelectStart)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    motion.removeEventListener('change', onMotionChange)
  }
}
