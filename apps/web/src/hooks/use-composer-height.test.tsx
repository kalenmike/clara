import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useComposerHeight } from '@/hooks/use-composer-height'

const storage = new Map<string, string>()

function stubViewport({
  width,
  height,
  rootFontSize,
}: {
  width: number
  height: number
  rootFontSize: string
}) {
  vi.stubGlobal('document', { documentElement: {} })
  vi.stubGlobal('window', {
    innerWidth: width,
    innerHeight: height,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    getComputedStyle: () => ({ fontSize: rootFontSize }),
  })
}

function Probe() {
  const { height, minHeight, maxHeight } = useComposerHeight()
  return (
    <span>
      {height}/{minHeight}/{maxHeight}
    </span>
  )
}

afterEach(() => {
  storage.clear()
  vi.unstubAllGlobals()
})

describe('useComposerHeight scaling', () => {
  it('keeps stored height in design px and clamps to the scaled viewport', () => {
    storage.set('clara.composerHeight', '700')

    stubViewport({ width: 1200, height: 900, rootFontSize: '16px' })
    expect(renderToStaticMarkup(<Probe />)).toContain('700/176/700')

    stubViewport({ width: 1200, height: 900, rootFontSize: '20px' })
    expect(renderToStaticMarkup(<Probe />)).toContain('520/176/520')
  })
})
