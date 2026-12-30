import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtifactViewer } from '@/components/files/artifact-viewer'

const read = vi.hoisted(() => ({ data: {} as Record<string, unknown> }))

vi.mock('@/features/files/use-artifacts', () => ({
  useArtifactRead: () => ({ data: read.data, isPending: false, isError: false, isFetching: false }),
  useArtifactActions: () => ({}),
}))

const render = () =>
  renderToStaticMarkup(
    <TooltipProvider>
      <ArtifactViewer threadID="t1" artifactID="a1" onSend={vi.fn()} onClose={vi.fn()} />
    </TooltipProvider>
  )

describe('ArtifactViewer', () => {
  beforeEach(() => {
    read.data = { id: 'a1', size: 6, modified: 1, truncated: false }
  })

  it('renders a plan as Markdown with copy and download', () => {
    Object.assign(read.data, {
      path: '/home/me/plan.md',
      mime: 'text/markdown',
      encoding: 'utf8',
      content: '# Plan',
    })
    const html = render()
    expect(html).toMatch(/<h1[^>]*>Plan<\/h1>/)
    expect(html).toContain('Copy contents')
    expect(html).toContain('Download')
  })

  it('shows an image from a data URL', () => {
    Object.assign(read.data, {
      path: '/tmp/a.png',
      mime: 'image/png',
      encoding: 'base64',
      content: 'iVA=',
    })
    const html = render()
    expect(html).toContain('src="data:image/png;base64,iVA="')
    expect(html).toContain('Copy image')
    expect(html).not.toContain('Binary file')
  })

  it('never renders HTML an agent wrote', () => {
    Object.assign(read.data, {
      path: '/tmp/a.html',
      mime: 'text/html',
      encoding: 'utf8',
      content: '<h1>Report</h1>',
    })
    expect(render()).not.toContain('<h1>Report')
  })

  it('offers no copy or download for a file too large to send', () => {
    Object.assign(read.data, {
      path: '/tmp/a.png',
      mime: 'image/png',
      encoding: 'base64',
      content: '',
      truncated: true,
    })
    const html = render()
    expect(html).toContain('too large')
    expect(html).not.toContain('Copy image')
    expect(html).not.toContain('>Download<')
  })
})
