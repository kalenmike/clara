import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraCaseThread } from '@clara/api-contract'
import { CaseThreadsSection } from '@/components/cases/case-threads-section'

function thread(overrides: Partial<ClaraCaseThread> = {}): ClaraCaseThread {
  return {
    harnessID: 'harness-1',
    threadID: 'thread-1',
    spaceID: 'space-1',
    title: 'Primary thread',
    explicit: true,
    updatedAt: Date.now() - 60_000,
    ...overrides,
  }
}

function render({
  threads,
  readOnly = false,
}: {
  threads: readonly ClaraCaseThread[]
  readOnly?: boolean
}) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <CaseThreadsSection
        threads={threads}
        spaceID="space-1"
        readOnly={readOnly}
        onAdd={() => undefined}
        onRemove={() => undefined}
      />
    </MemoryRouter>
  )
}

describe('CaseThreadsSection', () => {
  const root = thread({ threadID: 'root', title: 'Root thread', explicit: true })
  const child = thread({
    threadID: 'child',
    title: 'Child thread',
    explicit: false,
    inheritedFrom: { harnessID: 'harness-1', threadID: 'root' },
  })

  it('shows explicit threads as roots with inherited descendants marked underneath', () => {
    const html = render({ threads: [root, child] })

    expect(html).toContain('Root thread')
    expect(html).toContain('Child thread')
    expect(html).toContain('href="/s/space-1/t/root"')
    expect(html).toContain('href="/s/space-1/t/child"')
    expect(html).toContain('Inherited')
    expect(html).toContain('Inherited from Root thread')
    expect(html).toContain('Add threads')
    expect(html).toContain('Remove Root thread from Case')
    expect(html).not.toContain('Remove Child thread from Case')
  })

  it('previews automatic subthread inclusion when empty', () => {
    const html = render({ threads: [] })

    expect(html).toContain('No threads linked yet.')
    expect(html).toContain('subthreads automatically')
  })

  it('hides add and remove controls for an archived Case', () => {
    const html = render({ threads: [root, child], readOnly: true })

    expect(html).toContain('Root thread')
    expect(html).toContain('Inherited')
    expect(html).not.toContain('Add threads')
    expect(html).not.toContain('Remove Root thread from Case')
    expect(html).not.toContain('aria-label="Remove')
  })
})
