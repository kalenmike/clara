import { useEffect, useRef } from 'react'
import { mountMatrixRain } from '@/components/start/matrix-rain-canvas'

/** The palette-colored rain behind the Space start view. */
export function MatrixRain({ enabled }: { enabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return
    return mountMatrixRain(canvas)
  }, [enabled])

  if (!enabled) return null

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="block size-full opacity-60 [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
      />
    </div>
  )
}
