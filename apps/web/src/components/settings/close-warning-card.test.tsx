import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ desktop: true }))
vi.mock('@/lib/runtime', () => ({
  get isDesktop() {
    return runtime.desktop
  },
}))

vi.mock('@clara/ui/components/select', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Select: ({ value, children }: { value?: string; children?: ReactNode }) => (
      <div data-value={value}>{children}</div>
    ),
    SelectContent: Box,
    SelectItem: Box,
    SelectTrigger: Box,
    SelectValue: () => null,
  }
})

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
    expect(html).toContain('Closing with running threads')
    expect(html).toContain(
      'Choose what happens to running threads and background jobs when you close Clara.'
    )
    expect(html).toContain('When work is running')
    expect(html).toContain('Ask every time')
    expect(html).toContain('End all threads')
    expect(html).toContain('Leave running')
    expect(html).toContain('data-value="leave"')
  })

  it('reflects the stored preference', () => {
    storage.set('clara.closeWarning', 'end')
    expect(renderToStaticMarkup(<CloseWarningCard />)).toContain('data-value="end"')
  })

  it('shows an earlier enabled switch as asking every time', () => {
    storage.set('clara.closeWarning', 'on')
    expect(renderToStaticMarkup(<CloseWarningCard />)).toContain('data-value="ask"')
  })

  it('stays hidden outside the desktop app', () => {
    runtime.desktop = false
    expect(renderToStaticMarkup(<CloseWarningCard />)).not.toContain('setting-close-warning')
  })
})
