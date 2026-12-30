import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dragPanelWidth, maxPanelWidth } from '@/hooks/use-panel-width'
import { useSidebarWidth } from '@/hooks/use-sidebar-width'

const storage = new Map<string, string>()

function stubViewport({ width, rootFontSize }: { width: number; rootFontSize: string }) {
  vi.stubGlobal('document', { documentElement: {} })
  vi.stubGlobal('window', {
    innerWidth: width,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    getComputedStyle: () => ({ fontSize: rootFontSize }),
  })
}

function Probe() {
  const { width } = useSidebarWidth()
  return <span>{width}</span>
}

afterEach(() => {
  storage.clear()
  vi.unstubAllGlobals()
})

describe('panel width scaling', () => {
  it('clamps design widths against a design-px viewport', () => {
    expect(
      maxPanelWidth({
        viewportWidth: 900,
        scaleFactor: 1,
        contentMinWidth: 360,
        reserved: 288,
        min: 208,
        max: 480,
      })
    ).toBe(252)

    expect(
      maxPanelWidth({
        viewportWidth: 900,
        scaleFactor: 1.25,
        contentMinWidth: 360,
        reserved: 288,
        min: 208,
        max: 480,
      })
    ).toBe(208)
  })

  it('converts pointer deltas from CSS px into design px for each edge', () => {
    expect(
      dragPanelWidth({ edge: 'right', startWidth: 288, pointerDelta: 40, scaleFactor: 1.25 })
    ).toBe(320)
    expect(
      dragPanelWidth({ edge: 'left', startWidth: 320, pointerDelta: -40, scaleFactor: 1.25 })
    ).toBe(352)
    expect(
      dragPanelWidth({ edge: 'right', startWidth: 288, pointerDelta: 40, scaleFactor: 1 })
    ).toBe(328)
  })

  it('clamps the restored width using the scaled root font size', () => {
    stubViewport({ width: 700, rootFontSize: '16px' })
    expect(renderToStaticMarkup(<Probe />)).toContain('288')

    stubViewport({ width: 700, rootFontSize: '20px' })
    expect(renderToStaticMarkup(<Probe />)).toContain('208')
  })
})
