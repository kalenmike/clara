/** The root font size the interface is designed against. */
export const DESIGN_ROOT_FONT_SIZE = 16

/** Convert a design px measurement into the rem length that scales with the UI. */
export function designPxToRem(px: number): string {
  return `${px / DESIGN_ROOT_FONT_SIZE}rem`
}

/**
 * The current root font-size relative to the 16px design root. Pointer deltas
 * and viewport measurements arrive in CSS px, so interactive sizing divides
 * them by this factor to work in design px.
 */
export function rootScaleFactor(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 1
  if (typeof window.getComputedStyle !== 'function') return 1
  const fontSize = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize)
  if (!Number.isFinite(fontSize) || fontSize <= 0) return 1
  return fontSize / DESIGN_ROOT_FONT_SIZE
}

/** The viewport size in design px, so layout clamps scale with the UI. */
export function designViewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 0, height: 0 }
  const scale = rootScaleFactor()
  return { width: window.innerWidth / scale, height: window.innerHeight / scale }
}
