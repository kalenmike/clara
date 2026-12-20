import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
  const queryClient = new QueryClient()
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <ThreadGitSection directory="/work/repo" harnessID="harness-1" />
    </QueryClientProvider>
  )
}

describe('ThreadGitSection', () => {
  it('starts expanded with the summary above only the Changes and Commits tabs', () => {
    const html = render()

    expect(html).toContain('aria-label="Git"')
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('>Changes</button>')
    expect(html).toContain('>Commits</button>')
    expect(html).not.toContain('>Info</button>')
    expect(html).toContain('Git summary content')
    expect(html).toContain('title="Refresh git"')
    expect(html.indexOf('Git summary content')).toBeLessThan(html.indexOf('>Changes</button>'))
    expect(html.indexOf('Git summary content')).toBeLessThan(html.indexOf('>Commits</button>'))
  })

  it('renders its content without an inner height cap or scroll container', () => {
    const html = render()

    expect(html).not.toContain('max-h-')
    expect(html).not.toContain('overflow-y-auto')
  })

  it('mounts only the default Changes view', () => {
    const html = render()

    expect(html).toContain('Git changes content')
    expect(html).not.toContain('Git commits content')
  })
})
