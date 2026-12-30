import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraHarnessConnection } from '@clara/api-contract'
import { HarnessIdentity, HarnessTabs } from '@/components/chat/harness-selector'
import { harnessKindOptions } from '@/features/models/harness-models'

function harness(kind: string, overrides: Partial<ClaraHarnessConnection> = {}) {
  return { harnessID: kind, kind, label: kind, online: true, capabilities: {}, ...overrides }
}

function tabs(harnesses: ClaraHarnessConnection[], selected?: string) {
  return renderToStaticMarkup(
    <HarnessTabs options={harnessKindOptions(harnesses)} selected={selected} onSelect={() => {}} />
  )
}

describe('HarnessTabs', () => {
  it('names the selected tab in the caption and leaves out absent harnesses', () => {
    const html = tabs([harness('opencode'), harness('claude')], 'claude')
    expect(html).toContain('aria-label="All harnesses"')
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*aria-label="Claude Code"/)
    expect(html).toContain('>Claude Code</span>')
    expect(html).not.toContain('Pi')
  })

  it('keeps an offline harness focusable and says why it is off', () => {
    const html = tabs([harness('opencode'), harness('pi', { online: false })], 'opencode')
    expect(html).toMatch(
      /role="tab"[^>]*aria-selected="false"[^>]*aria-label="Pi is offline" aria-disabled="true"/
    )
    expect(html).not.toContain(' disabled=""')
    expect(html).not.toContain('All harnesses')
  })

  it('adds a Favorites tab that replaces the pressed harness tab', () => {
    const html = renderToStaticMarkup(
      <HarnessTabs
        options={harnessKindOptions([harness('opencode'), harness('claude')])}
        selected="claude"
        onSelect={() => {}}
        favorites={{ selected: true, onSelect: () => {} }}
      />
    )
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*aria-label="Favorites"/)
    expect(html).toContain('>Favorites</span>')
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*aria-label="Claude Code"/)
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*aria-label="All harnesses"/)
  })
})

describe('HarnessIdentity', () => {
  const line = (item: ClaraHarnessConnection, locked: boolean) =>
    renderToStaticMarkup(<HarnessIdentity harnesses={[item]} locked={locked} />)

  it('shows the lock only for a started thread', () => {
    expect(line(harness('claude'), true)).toContain('Set for this thread')
    expect(line(harness('claude'), false)).not.toContain('Set for this thread')
  })

  it('reports an unavailable harness instead of the lock', () => {
    const offline = line(harness('claude', { online: false }), true)
    expect(offline).toContain('Offline')
    expect(offline).not.toContain('Set for this thread')
    expect(line(harness('claude', { harnessReachable: false }), true)).toContain('Not responding')
  })

  it('stays empty while the harness is unknown', () => {
    expect(line(harness('', { online: false }), true)).toBe('')
  })

  it('adds the Favorites tab and a harness tab when favorites are shown', () => {
    const html = renderToStaticMarkup(
      <HarnessIdentity
        harnesses={[harness('claude')]}
        locked
        favorites={{ selected: true, onSelect: () => {}, onSelectHarness: () => {} }}
      />
    )
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*aria-label="Favorites"/)
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*aria-label="claude"/)
    expect(html).toContain('Set for this thread')
  })
})
