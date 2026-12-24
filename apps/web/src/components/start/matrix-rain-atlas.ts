import { RAIN_FONT_SIZE, RAIN_GLYPHS } from '@/components/start/matrix-rain-model'

const FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
const HEAD_GLOW = 7
/** Room for the head glow around a sprite, in CSS pixels. */
const HEAD_PADDING = 10
/** Body glyphs have no glow, so they only need room for antialiasing. */
const BODY_PADDING = 1

export type RainColors = {
  primary: string
  accent: string
}

/** One square region of the atlas, in device pixels. */
export type RainSprite = {
  left: number
  top: number
  size: number
}

export type RainAtlas = {
  canvas: HTMLCanvasElement
  sprite: (glyph: string, accent: boolean, head: boolean) => RainSprite | undefined
}

/**
 * Every glyph drawn once per color, with and without the head glow. Text
 * layout and shadow blur are far too costly to repeat for each glyph in each
 * frame. A glyph sits in the middle of its sprite.
 */
export function createRainAtlas(colors: RainColors, dpr: number): RainAtlas | null {
  const cell = Math.ceil((RAIN_FONT_SIZE + HEAD_PADDING * 2) * dpr)
  const canvas = document.createElement('canvas')
  canvas.width = cell * RAIN_GLYPHS.length
  canvas.height = cell * 4
  const context = canvas.getContext('2d')
  if (!context) return null

  const sprites = new Map<string, RainSprite>()
  const bodyInset = Math.floor((HEAD_PADDING - BODY_PADDING) * dpr)
  const origin = (cell - RAIN_FONT_SIZE * dpr) / 2
  context.font = `${RAIN_FONT_SIZE * dpr}px ${FONT_STACK}`
  context.textBaseline = 'top'

  for (let row = 0; row < 4; row += 1) {
    const head = row % 2 === 1
    const inset = head ? 0 : bodyInset
    context.fillStyle = row < 2 ? colors.primary : colors.accent
    context.shadowColor = context.fillStyle
    context.shadowBlur = head ? HEAD_GLOW : 0

    Array.from(RAIN_GLYPHS, (glyph, column) => {
      context.fillText(glyph, column * cell + origin, row * cell + origin)
      sprites.set(`${row}${glyph}`, {
        left: column * cell + inset,
        top: row * cell + inset,
        size: cell - inset * 2,
      })
    })
  }

  return {
    canvas,
    sprite: (glyph, accent, head) => sprites.get(`${(accent ? 2 : 0) + (head ? 1 : 0)}${glyph}`),
  }
}
