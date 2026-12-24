import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { FileTree } from '@/components/layout/file-tree'

const TREE: Record<string, { path: string; name: string; type: 'file' | 'directory' }[]> = {
  '': [
    { path: 'src', name: 'src', type: 'directory' },
    { path: 'docs', name: 'docs', type: 'directory' },
    { path: 'README.md', name: 'README.md', type: 'file' },
  ],
  src: [{ path: 'src/main.ts', name: 'main.ts', type: 'file' }],
}

vi.mock('@/features/files/use-files', () => ({
  relativeFilePath: (_directory: string, path: string) => path,
  useFileFind: () => ({ data: [] }),
  useFileList: (_directory: string, path: string) => ({
    data: { entries: TREE[path] ?? [], truncated: false },
  }),
}))

function render(selected?: string) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <FileTree directory="/work/repo" selected={selected} onOpen={() => {}} />
    </QueryClientProvider>
  )
}

describe('FileTree', () => {
  it('lists one level with neutral folders and no indent guide', () => {
    const html = render()

    expect(html).toContain('README.md')
    expect(html).not.toContain('main.ts')
    expect(html).not.toContain('amber')
    expect(html).not.toContain('role="presentation"')
    expect(html).not.toContain('aria-current')
  })

  it('opens to the selected file, marks it, and guides the nested level', () => {
    const html = render('src/main.ts')

    expect(html.match(/aria-current="true"/g)).toHaveLength(1)
    expect(html).toMatch(
      /aria-current="true"[^>]*title="src\/main\.ts"|title="src\/main\.ts"[^>]*aria-current="true"/
    )
    expect(html.match(/role="presentation"/g)).toHaveLength(1)
  })
})
