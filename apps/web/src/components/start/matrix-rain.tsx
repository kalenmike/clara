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
    <div className="absolute inset-0 select-none overflow-hidden" aria-hidden="true">
      <canvas
        ref={canvasRef}
        draggable={false}
        onDragStart={(event) => event.preventDefault()}
        className="block size-full cursor-default opacity-60 [-webkit-user-drag:none] [mask-image:linear-gradient(to_bottom,transparent,black_12%,black_88%,transparent)]"
      />
    </div>
  )
}
