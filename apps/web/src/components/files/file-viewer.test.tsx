import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { describe, expect, it, vi } from 'vitest'
import { FileViewer } from '@/components/files/file-viewer'

const file = vi.hoisted(() => ({
  content: '# Release notes\n\n- First change\n- **Second** change\n',
}))

vi.mock('@/features/files/use-files', () => ({
  useFileRead: () => ({
    data: {
      content: file.content,
      binary: false,
      size: file.content.length,
      truncated: false,
    },
    isPending: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}))

function render(path: string) {
  return renderToStaticMarkup(
    <TooltipProvider>
      <FileViewer directory="/work/repo" path={path} onSend={vi.fn()} onClose={vi.fn()} />
    </TooltipProvider>
  )
}

describe('FileViewer Markdown', () => {
  it('renders an opened markdown file as formatted markdown', () => {
    const html = render('docs/README.md')

    expect(html).toMatch(/<h1[^>]*>Release notes<\/h1>/)
    expect(html).toMatch(/<ul[^>]*>/)
    expect(html).toMatch(/<li[^>]*>First change<\/li>/)
    expect(html).toMatch(/<strong[^>]*>Second<\/strong>/)
    expect(html).not.toContain('&#x23; Release notes')
    expect(html).not.toContain('Wrap long lines')
    expect(html).not.toContain('Find in file')
  })

  it('recognizes .markdown files regardless of case', () => {
    const html = render('NOTES.MARKDOWN')

    expect(html).toMatch(/<h1[^>]*>Release notes<\/h1>/)
  })

  it('keeps the source viewer for non-markdown text files', () => {
    const html = render('src/index.ts')

    expect(html).not.toContain('>Release notes</h1>')
    expect(html).toContain('Find in file')
    expect(html).not.toContain('aria-label="File view"')
  })

  it('offers Preview and Source for markdown and SVG, starting in Preview', () => {
    expect(render('docs/README.md')).toContain('aria-label="File view"')

    const html = render('docs/README.md')
    expect(html).toMatch(/role="tab"[^>]*aria-label="Preview"|aria-label="Preview"[^>]*role="tab"/)
    expect(html).not.toContain('>Source<')

    const svg = render('logo.svg')
    expect(svg).toContain('aria-label="File view"')
    expect(svg).toContain('src="data:image/svg+xml')
    expect(svg).not.toContain('Find in file')
  })
})
