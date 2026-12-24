export const CORNERS = {
  'bottom-left': { label: 'Bottom left', className: 'bottom-2 left-2' },
  'bottom-right': { label: 'Bottom right', className: 'right-2 bottom-2' },
  'top-left': { label: 'Top left', className: 'top-2 left-2' },
  'top-right': { label: 'Top right', className: 'top-2 right-2' },
} as const
export type Corner = keyof typeof CORNERS

export function isCorner(value: string | null): value is Corner {
  return value !== null && Object.hasOwn(CORNERS, value)
}

/** The corner of the viewport quadrant that holds the point. */
export function nearestCorner(
  point: { x: number; y: number },
  viewport: { width: number; height: number }
): Corner {
  const vertical = point.y < viewport.height / 2 ? 'top' : 'bottom'
  const horizontal = point.x < viewport.width / 2 ? 'left' : 'right'
  return `${vertical}-${horizontal}`
}
