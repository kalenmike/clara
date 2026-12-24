import type { RainOptions } from '@/components/start/matrix-rain-canvas'

type RainEngine = {
  mountMatrixRain: (canvas: HTMLCanvasElement, options: RainOptions) => () => void
}

/**
 * Load the engine on demand, so a device with the rain turned off never
 * evaluates it. A failed load only costs the decoration.
 */
export function startMatrixRain(
  canvas: HTMLCanvasElement,
  options: RainOptions,
  load: () => Promise<RainEngine> = () => import('@/components/start/matrix-rain-canvas')
): () => void {
  let stopped = false
  let dispose: (() => void) | undefined

  load()
    .then((engine) => {
      if (!stopped) dispose = engine.mountMatrixRain(canvas, options)
    })
    .catch(() => {})

  return () => {
    stopped = true
    dispose?.()
  }
}
