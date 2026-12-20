import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ThreadGitSection } from '@/components/layout/thread-git-section'

vi.mock('@/components/layout/thread-vcs-section', () => ({
  ThreadVcsSection: () => <div>Git summary content</div>,
}))

vi.mock('@/components/layout/git-panel', () => ({
  GitChangesPanel: () => <div>Git changes content</div>,
  GitCommitsPanel: () => <div>Git commits content</div>,
}))

function render() {
  return renderToStaticMarkup(
    <ThreadGitSection directory="/work/repo" harnessID="harness-1" commitWindow={{ since: 1 }} />
  )
}

describe('ThreadGitSection', () => {
  it('starts expanded on the Info view', () => {
    const html = render()

    expect(html).toContain('aria-label="Git"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Info</button>')
    expect(html).toContain('>Changes</button>')
    expect(html).toContain('>Commits</button>')
    expect(html).toContain('Git summary content')
  })

  it('renders its content without an inner height cap or scroll container', () => {
    const html = render()

    expect(html).not.toContain('max-h-')
    expect(html).not.toContain('overflow-y-auto')
  })

  it('does not mount the inactive Changes or Commits views', () => {
    const html = render()

    expect(html).not.toContain('Git changes content')
    expect(html).not.toContain('Git commits content')
  })
})
