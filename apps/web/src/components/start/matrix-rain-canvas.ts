import {
  advanceRain,
  createRainState,
  RAIN_FONT_SIZE,
  spawnRainBurst,
  type RainPointer,
  type RainState,
} from '@/components/start/matrix-rain-model'

const FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

type RainColors = {
  primary: string
  accent: string
}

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
export function mountMatrixRain(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext('2d')
  if (!context) return () => {}

  let state: RainState | null = null
  let width = 0
  let height = 0
  let dpr = 1
  let colors = resolveColors()
  let frame = 0
  let lastTime = 0
  let disposed = false
  let reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const pointer: RainPointer & { targetX: number; targetY: number; active: boolean } = {
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    strength: 0,
    vx: 0,
    active: false,
  }
  let hasPointerPosition = false

  const draw = () => {
    if (!state) return

    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, width, height)
    context.font = `${RAIN_FONT_SIZE}px ${FONT_STACK}`
    context.textBaseline = 'top'

    const paintGlyph = (
      x: number,
      y: number,
      glyph: string,
      alpha: number,
      color: string,
      head: boolean
    ) => {
      if (y < -RAIN_FONT_SIZE || y > height) return
      context.globalAlpha = alpha
      context.fillStyle = color
      if (head) {
        context.shadowBlur = 7
        context.shadowColor = color
      }
      context.fillText(glyph, x, y)
      if (head) context.shadowBlur = 0
    }

    for (const stream of state.streams) {
      const color = stream.accent ? colors.accent : colors.primary

      for (let index = 0; index < stream.glyphs.length; index += 1) {
        const glyph = stream.glyphs[index]
        if (!glyph) continue

        const y = stream.headY - index * RAIN_FONT_SIZE
        const remaining = 1 - index / stream.glyphs.length
        const alpha = (index === 0 ? 0.62 : 0.4 * remaining * remaining) * stream.brightness
        if (alpha <= 0.01) continue
        paintGlyph(glyph.x, y, glyph.glyph, alpha, color, index === 0)
      }
    }

    context.globalAlpha = 1
  }

  const tick = (time: number) => {
    if (disposed) return

    const dt = lastTime === 0 ? 0 : Math.min((time - lastTime) / 1000, 0.05)
    lastTime = time

    const previousX = pointer.x
    let snapped = false

    if (pointer.active) {
      if (!hasPointerPosition) {
        pointer.x = pointer.targetX
        pointer.y = pointer.targetY
        hasPointerPosition = true
        snapped = true
      }
      const follow = Math.min(1, dt * 14)
      pointer.x += (pointer.targetX - pointer.x) * follow
      pointer.y += (pointer.targetY - pointer.y) * follow
    }
    pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * Math.min(1, dt * 7)

    // Smoothed pointer speed feeds the wake; a snap on entry must not look
    // like a flick.
    const instantVx = dt > 0 && !snapped ? (pointer.x - previousX) / dt : 0
    pointer.vx += (instantVx - pointer.vx) * Math.min(1, dt * 20)

    if (state) advanceRain(state, dt, pointer)
    draw()

    frame = requestAnimationFrame(tick)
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
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    state = createRainState(width, height, RAIN_FONT_SIZE)
    if (reduced) draw()
  }

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return

    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      pointer.active = false
      return
    }

    if (!pointer.active) hasPointerPosition = false
    pointer.targetX = x
    pointer.targetY = y
    pointer.active = true
  }

  const onPointerLeave = (event: PointerEvent) => {
    if (event.relatedTarget) return
    pointer.active = false
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !state) return

    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return

    spawnRainBurst(state, x, y)
    if (reduced) draw()
  }

  const onDragStart = (event: DragEvent) => {
    event.preventDefault()
  }

  const onBlur = () => {
    pointer.active = false
  }

  const onVisibilityChange = () => {
    if (document.hidden) stop()
    else start()
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const onMotionChange = () => {
    reduced = motion.matches
    if (reduced) {
      stop()
      draw()
    } else {
      start()
    }
  }

  const themeObserver = new MutationObserver(() => {
    colors = resolveColors()
    if (reduced) draw()
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  })

  const resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(canvas)

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('dragstart', onDragStart)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerout', onPointerLeave)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVisibilityChange)
  motion.addEventListener('change', onMotionChange)

  measure()
  start()

  return () => {
    disposed = true
    stop()
    resizeObserver.disconnect()
    themeObserver.disconnect()
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('dragstart', onDragStart)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerout', onPointerLeave)
    window.removeEventListener('blur', onBlur)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    motion.removeEventListener('change', onMotionChange)
  }
}
