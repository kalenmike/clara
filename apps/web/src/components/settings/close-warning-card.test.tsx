import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ desktop: true }))
vi.mock('@/lib/runtime', () => ({
  get isDesktop() {
    return runtime.desktop
  },
}))

import { CloseWarningCard } from './close-warning-card'
import { resetCloseWarningForTests } from '@/features/desktop/close-warning-settings'

const storage = new Map<string, string>()

beforeEach(() => {
  runtime.desktop = true
  storage.clear()
  resetCloseWarningForTests()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
})

afterEach(() => {
  resetCloseWarningForTests()
  vi.unstubAllGlobals()
})

describe('CloseWarningCard', () => {
  it('renders the desktop preference and description', () => {
    const html = renderToStaticMarkup(<CloseWarningCard />)

    expect(html).toContain('id="setting-close-warning"')
    expect(html).toContain('Ask before closing with running threads')
    expect(html).toContain(
      'When you close Clara, show threads that are still running and let you end them first.'
    )
    expect(html).toContain('aria-checked="false"')
  })

  it('reflects the stored preference', () => {
    storage.set('clara.closeWarning', 'on')
    expect(renderToStaticMarkup(<CloseWarningCard />)).toContain('aria-checked="true"')
  })

  it('stays hidden outside the desktop app', () => {
    runtime.desktop = false
    expect(renderToStaticMarkup(<CloseWarningCard />)).not.toContain('setting-close-warning')
  })
})
