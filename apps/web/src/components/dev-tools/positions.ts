export const POSITIONS = {
  'bottom-left': { label: 'Bottom left', className: 'bottom-2 left-2' },
  'bottom-center': { label: 'Bottom middle', className: 'bottom-2 left-1/2 -translate-x-1/2' },
  'bottom-right': { label: 'Bottom right', className: 'right-2 bottom-2' },
  'top-left': { label: 'Top left', className: 'top-2 left-2' },
  'top-center': { label: 'Top middle', className: 'top-2 left-1/2 -translate-x-1/2' },
  'top-right': { label: 'Top right', className: 'top-2 right-2' },
} as const
export type Position = keyof typeof POSITIONS

export function isPosition(value: string | null): value is Position {
  return value !== null && Object.hasOwn(POSITIONS, value)
}

/** Split the viewport into top and bottom halves and left, middle, and right thirds. */
export function nearestPosition(
  point: { x: number; y: number },
  viewport: { width: number; height: number }
): Position {
  const vertical = point.y < viewport.height / 2 ? 'top' : 'bottom'
  const third = viewport.width / 3
  const horizontal = point.x < third ? 'left' : point.x < third * 2 ? 'center' : 'right'
  return `${vertical}-${horizontal}`
}
