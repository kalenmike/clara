import { describe, expect, it, vi } from 'vitest'
import { startMatrixRain } from '@/components/start/matrix-rain-loader'

const canvas = {} as HTMLCanvasElement
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('startMatrixRain', () => {
  it('mounts once loaded and disposes on stop', async () => {
    const dispose = vi.fn()
    const mountMatrixRain = vi.fn(() => dispose)
    const stop = startMatrixRain(canvas, { ambient: true }, async () => ({ mountMatrixRain }))
    await flush()

    expect(mountMatrixRain).toHaveBeenCalledWith(canvas, { ambient: true })
    stop()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('never mounts when it is turned off before the engine arrives', async () => {
    const mountMatrixRain = vi.fn(() => () => {})
    startMatrixRain(canvas, { ambient: false }, async () => ({ mountMatrixRain }))()
    await flush()

    expect(mountMatrixRain).not.toHaveBeenCalled()
  })

  it('stays silent when the engine cannot load', async () => {
    const stop = startMatrixRain(canvas, { ambient: false }, () =>
      Promise.reject(new Error('stale chunk'))
    )
    await flush()

    expect(stop).not.toThrow()
  })
})
