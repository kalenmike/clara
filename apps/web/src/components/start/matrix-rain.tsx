import { useEffect, useRef } from 'react'
import { startMatrixRain } from '@/components/start/matrix-rain-loader'

/** The palette-colored rain behind the center view. Off renders and loads nothing. */
export function MatrixRain({
  enabled,
  ambient = false,
}: {
  enabled: boolean
  /** Dimmer, for views whose text sits directly on the rain. */
  ambient?: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return
    return startMatrixRain(canvas, { ambient })
  }, [enabled, ambient])

  if (!enabled) return null

  return (
    <div className="absolute inset-0 select-none overflow-hidden" aria-hidden="true">
      <canvas
        ref={canvasRef}
        draggable={false}
        onDragStart={(event) => event.preventDefault()}
        className="block size-full cursor-default [-webkit-user-drag:none]"
      />
    </div>
  )
}
