import { describe, expect, it } from 'vitest'
import {
  LOGO_HEIGHT,
  LOGO_PIXELS,
  LOGO_WIDTH,
  logoPlainRows,
  logoRows,
  REDUCED_LOGO_HEIGHT,
  REDUCED_LOGO_PIXELS,
  REDUCED_LOGO_WIDTH,
} from './logo.ts'
import { brandGradient } from '../theme.ts'

describe('LOGO_PIXELS', () => {
  it('is a rectangular bitmap', () => {
    expect(LOGO_PIXELS).toHaveLength(LOGO_HEIGHT)
    for (const row of LOGO_PIXELS) {
      expect(row).toHaveLength(LOGO_WIDTH)
      expect(row).toMatch(/^[#.]+$/)
    }
  })

  it('has a non-empty mask', () => {
    const filled = LOGO_PIXELS.join('').replaceAll('.', '')
    expect(filled.length).toBeGreaterThan(0)
  })

  it('stays open on the right side', () => {
    const rightmost = Math.max(
      ...LOGO_PIXELS.flatMap((row) => [...row].flatMap((cell, x) => (cell === '#' ? [x] : [])))
    )

    expect(rightmost).toBeGreaterThan(LOGO_WIDTH / 2)
    // The rightmost column has an endpoint above and below...
    expect(LOGO_PIXELS[1]?.[rightmost]).toBe('#')
    expect(LOGO_PIXELS[LOGO_HEIGHT - 2]?.[rightmost]).toBe('#')
    // ...but the middle rows are empty there, which is the aperture opening.
    expect(LOGO_PIXELS[Math.floor(LOGO_HEIGHT / 2) - 1]?.[rightmost]).toBe('.')
    expect(LOGO_PIXELS[Math.floor(LOGO_HEIGHT / 2)]?.[rightmost]).toBe('.')
  })

  it('provides a smaller mark that also opens right', () => {
    expect(REDUCED_LOGO_PIXELS).toHaveLength(REDUCED_LOGO_HEIGHT)
    for (const row of REDUCED_LOGO_PIXELS) expect(row).toHaveLength(REDUCED_LOGO_WIDTH)

    const rightmost = Math.max(
      ...REDUCED_LOGO_PIXELS.flatMap((row) =>
        [...row].flatMap((cell, x) => (cell === '#' ? [x] : []))
      )
    )
    expect(rightmost).toBeGreaterThan(REDUCED_LOGO_WIDTH / 2)
    expect(REDUCED_LOGO_PIXELS[0]?.[rightmost]).toBe('#')
    expect(REDUCED_LOGO_PIXELS[REDUCED_LOGO_HEIGHT - 1]?.[rightmost]).toBe('#')
    expect(REDUCED_LOGO_PIXELS[1]?.[rightmost]).toBe('.')
    expect(REDUCED_LOGO_PIXELS[2]?.[rightmost]).toBe('.')
  })
})

describe('logoPlainRows', () => {
  it('renders one half-block row per two bitmap rows', () => {
    const rows = logoPlainRows()
    expect(rows).toHaveLength(LOGO_HEIGHT / 2)
    for (const row of rows) {
      expect(row).toHaveLength(LOGO_WIDTH)
      expect(row).not.toContain('#')
      expect(row).toMatch(/^[▀▄█ ]+$/)
    }
    expect(rows.join('')).toMatch(/[▀▄█]/)
  })
})

describe('logoRows', () => {
  it('colors every filled cell with the brand gradient for its column', () => {
    const rows = logoRows()
    expect(rows).toHaveLength(LOGO_HEIGHT / 2)

    for (const row of rows) {
      expect(row).toHaveLength(LOGO_WIDTH)
      for (const [x, cell] of row.entries()) {
        expect(cell.text).toMatch(/^[▀▄█ ]$/)
        if (cell.text === ' ') {
          expect(cell.color).toBeUndefined()
        } else {
          expect(cell.color).toBe(brandGradient(x, LOGO_WIDTH))
        }
      }
    }
  })

  it('renders the reduced mark as two half-block rows', () => {
    const rows = logoRows(REDUCED_LOGO_PIXELS, REDUCED_LOGO_WIDTH)
    expect(rows).toHaveLength(REDUCED_LOGO_HEIGHT / 2)
    for (const row of rows) expect(row).toHaveLength(REDUCED_LOGO_WIDTH)
  })
})
