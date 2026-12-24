import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fulfillOpenRequest } from '@/hooks/use-section-open-request'

let frames: Map<number, () => void>

function runFrames() {
  const due = [...frames.values()]
  frames.clear()
  for (const frame of due) frame()
}

beforeEach(() => {
  frames = new Map()
  let id = 0
  vi.stubGlobal('window', {
    requestAnimationFrame: (callback: () => void) => {
      frames.set(++id, callback)
      return id
    },
    cancelAnimationFrame: (frame: number) => frames.delete(frame),
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('fulfillOpenRequest', () => {
  it('opens at once, then scrolls before it reports the request handled', () => {
    const calls: string[] = []
    fulfillOpenRequest({
      open: () => calls.push('open'),
      scroll: () => calls.push('scroll'),
      onHandled: () => calls.push('handled'),
    })
    expect(calls).toEqual(['open'])

    runFrames()
    expect(calls).toEqual(['open', 'scroll', 'handled'])
  })

  it('keeps the request when the section unmounts before the frame', () => {
    const onHandled = vi.fn()
    fulfillOpenRequest({ open: vi.fn(), onHandled })()
    runFrames()

    expect(onHandled).not.toHaveBeenCalled()
  })

  it('leaves a closed section closed on remount until it is requested again', () => {
    let request = true
    let open = false
    // Stands in for the section's effect, which runs on every mount.
    const mount = () => {
      if (!request) return
      fulfillOpenRequest({ open: () => (open = true), onHandled: () => (request = false) })
      runFrames()
    }

    mount()
    expect(open).toBe(true)

    open = false
    mount()
    expect(open).toBe(false)

    request = true
    mount()
    expect(open).toBe(true)
  })
})
