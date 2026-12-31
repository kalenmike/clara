import { renderToStaticMarkup } from 'react-dom/server'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileViewer } from '@/components/files/file-viewer'

const BASE_CONTENT = '# Release notes\n\n- First change\n- **Second** change\n'

const file = vi.hoisted(() => ({
  content: '',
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

beforeEach(() => {
  file.content = BASE_CONTENT
})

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

describe('FileViewer front matter', () => {
  it('shows front matter in a collapsed panel above the Markdown body', () => {
    file.content = '---\ntitle: Release notes\ntags:\n  - release\n  - docs\n---\n# Release notes\n'
    const html = render('docs/README.md')
    const details = /<details[^>]*data-slot="frontmatter"[^>]*>/.exec(html)?.[0]

    expect(details).toBeTruthy()
    expect(details).not.toMatch(/\sopen(?:=| |>)/)
    expect(html).toContain('Front matter')
    expect(html).toContain('2 fields')
    expect(html).toMatch(/<dt[^>]*><span[^>]*>title<\/span><\/dt>/)
    expect(html).toMatch(/<dt[^>]*><span[^>]*>tags<\/span><\/dt>/)
    expect(html).toMatch(/<span[^>]*>Release notes<\/span>/)
    expect(html).toContain('>release</span>')
    expect(html).toContain('>docs</span>')
    expect(html).toMatch(/<h1[^>]*>Release notes<\/h1>/)
    expect(html).not.toContain('<hr')
  })

  it('renders nested objects, lists, arrays of objects, and empty values', () => {
    file.content =
      '---\nmeta:\n  author: Ada\n  draft: false\ntags:\n  - release\n  - docs\nitems:\n  - name: One\n    count: 1\n  - name: Two\n    count: 2\nempty:\nemptyList: []\n---\nBody\n'
    const html = render('notes.md')

    expect(html).toContain('5 fields')
    expect(html).toMatch(/<dt[^>]*><span[^>]*>author<\/span><\/dt>/)
    expect(html).toMatch(/<span[^>]*>Ada<\/span>/)
    expect(html).toContain('>false</dd>')
    expect(html).toContain('>release</span>')
    expect(html).toMatch(/<dt[^>]*><span[^>]*>name<\/span><\/dt>/)
    expect(html).toMatch(/<span[^>]*>One<\/span>/)
    expect(html).toContain('>1</dd>')
    expect(html).toContain('>2</dd>')
    expect(html).toContain('>[]</span>')
    expect(html).toContain('—')
  })

  it('leaves empty, invalid, and non-mapping front matter to the Markdown renderer', () => {
    file.content = '---\n---\n# Heading\n'
    const empty = render('empty.md')
    expect(empty).not.toContain('data-slot="frontmatter"')
    expect(empty).toMatch(/<h1[^>]*>Heading<\/h1>/)

    file.content = '---\ntitle: [broken\n---\n# Heading\n'
    const invalid = render('invalid.md')
    expect(invalid).not.toContain('data-slot="frontmatter"')
    expect(invalid).toContain('title: [broken')
    expect(invalid).toMatch(/<h1[^>]*>Heading<\/h1>/)
  })
})
