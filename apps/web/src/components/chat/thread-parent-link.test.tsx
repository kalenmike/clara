import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { ThreadParentLink } from '@/components/chat/thread-parent-link'

type ThreadLinkFields = Pick<ClaraThread, 'parentID' | 'fork'>

function render(thread: ThreadLinkFields | undefined, spaceID: string | null = 'space-1') {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ThreadParentLink thread={thread} spaceID={spaceID ?? undefined} />
    </MemoryRouter>
  )
}

describe('ThreadParentLink', () => {
  it('links a subthread to its parent thread in the selected Space', () => {
    const html = render({ parentID: 'parent-1' })

    expect(html).toContain('href="/s/space-1/t/parent-1"')
    expect(html).toContain('aria-label="Open parent thread"')
  })

  it('escapes IDs that need URL encoding', () => {
    const html = render({ parentID: 'parent/1' }, 'space/1')

    expect(html).toContain('href="/s/space%2F1/t/parent%2F1"')
  })

  it('renders nothing without a parent, Space, or for forks', () => {
    expect(render(undefined)).toBe('')
    expect(render({})).toBe('')
    expect(render({ parentID: 'parent-1' }, null)).toBe('')
    expect(
      render({
        parentID: 'parent-1',
        fork: { threadID: 'parent-1', boundary: { type: 'before', messageID: 'm1' } },
      })
    ).toBe('')
  })
})
