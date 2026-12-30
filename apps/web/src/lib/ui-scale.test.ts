import { afterEach, describe, expect, it, vi } from 'vitest'
import { designPxToRem, designViewportSize, rootScaleFactor } from './ui-scale'

afterEach(() => vi.unstubAllGlobals())

function stubRootFontSize(fontSize: string, width = 1000, height = 800) {
  vi.stubGlobal('document', { documentElement: {} })
  vi.stubGlobal('window', {
    innerWidth: width,
    innerHeight: height,
    getComputedStyle: () => ({ fontSize }),
  })
}

describe('ui scale', () => {
  it('converts design px to rem at 16px per rem', () => {
    expect(designPxToRem(288)).toBe('18rem')
    expect(designPxToRem(320)).toBe('20rem')
    expect(designPxToRem(360)).toBe('22.5rem')
  })

  it('reads the current root scale factor from the computed root font size', () => {
    vi.stubGlobal('window', undefined)
    vi.stubGlobal('document', undefined)
    expect(rootScaleFactor()).toBe(1)

    stubRootFontSize('')
    expect(rootScaleFactor()).toBe(1)

    stubRootFontSize('16px')
    expect(rootScaleFactor()).toBe(1)

    stubRootFontSize('20px')
    expect(rootScaleFactor()).toBe(1.25)

    stubRootFontSize('14px')
    expect(rootScaleFactor()).toBe(0.875)
  })

  it('reports the viewport in design px so clamps scale with the interface', () => {
    stubRootFontSize('20px', 1000, 800)
    expect(designViewportSize()).toEqual({ width: 800, height: 640 })
  })
})
