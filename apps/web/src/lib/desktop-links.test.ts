import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@clara/ui/components/sonner'

vi.mock('@/lib/runtime', () => ({ isDesktop: true }))
vi.mock('@clara/ui/components/sonner', () => ({ toast: { error: vi.fn() } }))

import { externalURLForAnchor, installDesktopExternalLinks } from './desktop-links'

class FakeElement {
  anchor: FakeElement | null = null

  closest(selector: string): FakeElement | null {
    return selector === 'a[href]' ? this.anchor : null
  }
}

class FakeAnchor extends FakeElement {
  href: string
  private readonly attrs: Record<string, string>

  constructor(href: string, attrs: Record<string, string> = {}) {
    super()
    this.href = href
    this.attrs = attrs
    this.anchor = this
  }

  hasAttribute(name: string): boolean {
    return name in this.attrs
  }
}

class FakeChild extends FakeElement {
  constructor(anchor: FakeAnchor) {
    super()
    this.anchor = anchor
  }
}

type Listener = (event: MouseEvent) => void

function installFakeDocument() {
  const listeners = new Map<string, Set<Listener>>()
  const documentStub = {
    addEventListener: vi.fn((type: string, listener: Listener) => {
      const set = listeners.get(type) ?? new Set<Listener>()
      set.add(listener)
      listeners.set(type, set)
    }),
    removeEventListener: vi.fn((type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener)
    }),
    fire(type: string, event: MouseEvent) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener(event)
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    },
  }
  vi.stubGlobal('document', documentStub)
  return documentStub
}

function installFakeWindow(invoke?: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('window', {
    location: {
      href: 'http://localhost:5173/s/space-1/t/thread-1',
      origin: 'http://localhost:5173',
    },
    __TAURI__: invoke ? { core: { invoke } } : undefined,
  })
}

type FakeMouseEvent = MouseEvent & { preventDefault: ReturnType<typeof vi.fn> }

function mouseEvent(
  target: unknown,
  options: { button?: number; defaultPrevented?: boolean } = {}
): FakeMouseEvent {
  const event = {
    target,
    button: options.button ?? 0,
    defaultPrevented: options.defaultPrevented ?? false,
    preventDefault: vi.fn(),
  }
  event.preventDefault.mockImplementation(() => {
    event.defaultPrevented = true
  })
  return event as unknown as FakeMouseEvent
}

describe('externalURLForAnchor', () => {
  const base = 'http://localhost:5173/s/space-1/t/thread-1'
  const origin = 'http://localhost:5173'

  it('keeps web and mail links', () => {
    expect(externalURLForAnchor('https://example.com/a?b=1', base, origin)).toBe(
      'https://example.com/a?b=1'
    )
    expect(externalURLForAnchor('http://localhost:8788/docs', base, origin)).toBe(
      'http://localhost:8788/docs'
    )
    expect(externalURLForAnchor('mailto:user@example.com', base, origin)).toBe(
      'mailto:user@example.com'
    )
  })

  it('rejects app routes, unsupported schemes, and malformed links', () => {
    expect(externalURLForAnchor('/settings', base, origin)).toBeNull()
    expect(externalURLForAnchor('#top', base, origin)).toBeNull()
    expect(externalURLForAnchor('http://localhost:5173/settings', base, origin)).toBeNull()
    expect(externalURLForAnchor('javascript:alert(1)', base, origin)).toBeNull()
    expect(externalURLForAnchor('file:///etc/passwd', base, origin)).toBeNull()
    expect(externalURLForAnchor('http://[::1', base, origin)).toBeNull()
  })
})

describe('installDesktopExternalLinks', () => {
  let documentStub: ReturnType<typeof installFakeDocument>
  let invoke: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('Element', FakeElement)
    invoke = vi.fn().mockResolvedValue(undefined)
    installFakeWindow(invoke)
    documentStub = installFakeDocument()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends an external link click through the shell opener', () => {
    const cleanup = installDesktopExternalLinks()
    const target = new FakeChild(new FakeAnchor('https://example.com/docs'))
    const event = mouseEvent(target)

    documentStub.fire('click', event)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(invoke).toHaveBeenCalledWith('open_external_url', {
      url: 'https://example.com/docs',
    })
    cleanup()
  })

  it('handles middle clicks and mail links', () => {
    const cleanup = installDesktopExternalLinks()
    const target = new FakeChild(new FakeAnchor('mailto:user@example.com'))
    const event = mouseEvent(target, { button: 1 })

    documentStub.fire('auxclick', event)

    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(invoke).toHaveBeenCalledWith('open_external_url', {
      url: 'mailto:user@example.com',
    })
    cleanup()
  })

  it('leaves internal, unsupported, downloaded, and already-prevented links alone', () => {
    const cleanup = installDesktopExternalLinks()
    const anchors = [
      new FakeAnchor('/settings'),
      new FakeAnchor('http://localhost:5173/settings'),
      new FakeAnchor('javascript:alert(1)'),
      new FakeAnchor('https://example.com/file', { download: '' }),
    ]

    for (const anchor of anchors) {
      const event = mouseEvent(new FakeChild(anchor))
      documentStub.fire('click', event)
      expect(event.preventDefault).not.toHaveBeenCalled()
    }

    const handled = mouseEvent(new FakeChild(new FakeAnchor('https://example.com')), {
      defaultPrevented: true,
    })
    documentStub.fire('click', handled)
    expect(handled.preventDefault).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
    cleanup()
  })

  it('reports opener failures', async () => {
    invoke.mockRejectedValue(new Error('boom'))
    const cleanup = installDesktopExternalLinks()
    const event = mouseEvent(new FakeChild(new FakeAnchor('https://example.com')))

    documentStub.fire('click', event)
    await Promise.resolve()
    await Promise.resolve()

    expect(toast.error).toHaveBeenCalledWith('Could not open the link in your browser.')
    cleanup()
  })

  it('removes its listeners on cleanup', () => {
    const cleanup = installDesktopExternalLinks()
    expect(documentStub.listenerCount('click')).toBe(1)
    expect(documentStub.listenerCount('auxclick')).toBe(1)

    cleanup()

    expect(documentStub.listenerCount('click')).toBe(0)
    expect(documentStub.listenerCount('auxclick')).toBe(0)
  })

  it('does nothing outside the desktop build', async () => {
    vi.resetModules()
    vi.doMock('@/lib/runtime', () => ({ isDesktop: false }))
    const { installDesktopExternalLinks: installWebLinks } = await import('./desktop-links')

    const cleanup = installWebLinks()

    expect(documentStub.addEventListener).not.toHaveBeenCalled()
    cleanup()
    vi.doUnmock('@/lib/runtime')
  })
})
