import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { LinksPanel } from '@/components/layout/links-panel'

function user(text: string, created = Date.now()): ClaraThreadMessage {
  return { id: `user-${created}`, type: 'user', text, time: { created } }
}

const render = (messages: ClaraThreadMessage[]) =>
  renderToStaticMarkup(<LinksPanel messages={messages} />)

describe('LinksPanel', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null, setItem: () => {} } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('lists each external link with its label, address, and copy action', () => {
    const html = render([
      user(
        '[Documentation](https://example.com/docs), [Notes](notes.md), and https://example.org/guide'
      ),
    ])

    expect(html).toContain('aria-label="Links"')
    expect(html).toMatch(/Links<\/span>.*>2<\/span>/)
    expect(html).toContain('href="https://example.com/docs"')
    expect(html).toContain('href="https://example.org/guide"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('Documentation')
    expect(html).toContain('example.com/docs')
    expect(html).toContain('example.org/guide')
    expect(html).toContain('Actions for Documentation')
    expect(html).not.toContain('notes.md')
  })

  it('ignores local and non-HTTP links', () => {
    const html = render([user('[Notes](notes.md) and [Mail](mailto:hi@example.com)')])

    expect(html).toContain('No links yet.')
    expect(html).not.toContain('href=')
  })

  it('says when there are no links yet', () => {
    const html = render([user('No URLs here.')])

    expect(html).toContain('No links yet.')
    expect(html).toContain('External links shared or opened in this thread show here.')
  })
})
