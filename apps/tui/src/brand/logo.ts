import { brandGradient } from '../theme.ts'

/** One pixel is either filled (`#`) or empty (`.`). */
export const LOGO_WIDTH = 14
export const LOGO_HEIGHT = 8

/**
 * A 14x8 pixel aperture derived from the two open-right arcs in
 * `apps/web/src/components/brand/clara-mark.tsx`. The outer ring and the inner
 * ring both break on the right, so the mark reads as a paired "C" aperture.
 */
export const LOGO_PIXELS: readonly string[] = [
  '.....######...',
  '...###....##..',
  '...#..####....',
  '..##.#........',
  '..##.#........',
  '...#..####....',
  '...###....##..',
  '.....######...',
]

export const REDUCED_LOGO_WIDTH = 7
export const REDUCED_LOGO_HEIGHT = 4
/** A single simplified aperture for narrow headers; still open on the right. */
export const REDUCED_LOGO_PIXELS: readonly string[] = ['..###..', '.#.....', '.#.....', '..###..']

const FILLED = '#'
const SPACE = ' '

export type HalfBlock = ' ' | '▀' | '▄' | '█'

/** One terminal cell of the logo. Color is omitted for empty cells. */
export type LogoCell = {
  readonly text: HalfBlock
  readonly color?: string
}

export type LogoRow = readonly LogoCell[]

/**
 * The logo as plain Unicode half-block rows: each pair of bitmap rows becomes
 * one terminal row, so a 14x8 bitmap is 14x4 characters. No color, no Ink.
 */
export function logoPlainRows(
  pixels: readonly string[] = LOGO_PIXELS,
  width: number = LOGO_WIDTH
): string[] {
  return logoRows(pixels, width).map((row) => row.map((cell) => cell.text).join(''))
}

/**
 * The logo as Ink-ready cells. Filled cells carry the brand gradient for their
 * column; empty cells stay uncolored so the terminal background shows through.
 */
export function logoRows(
  pixels: readonly string[] = LOGO_PIXELS,
  width: number = LOGO_WIDTH
): LogoRow[] {
  const rows: LogoRow[] = []
  for (let y = 0; y < pixels.length; y += 2) {
    const cells: LogoCell[] = []
    for (let x = 0; x < width; x += 1) {
      const text = halfBlock(filled(pixels, x, y), filled(pixels, x, y + 1))
      cells.push(text === SPACE ? { text } : { text, color: brandGradient(x, width) })
    }
    rows.push(cells)
  }
  return rows
}

/** The smaller header mark: a simplified 7x4 aperture. */
export function reducedLogoRows(): LogoRow[] {
  return logoRows(REDUCED_LOGO_PIXELS, REDUCED_LOGO_WIDTH)
}

function filled(pixels: readonly string[], x: number, y: number): boolean {
  return pixels[y]?.[x] === FILLED
}

function halfBlock(top: boolean, bottom: boolean): HalfBlock {
  if (top && bottom) return '█'
  if (top) return '▀'
  if (bottom) return '▄'
  return SPACE
}
