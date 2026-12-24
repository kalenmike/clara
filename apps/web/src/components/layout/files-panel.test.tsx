import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FilesPanel } from '@/components/layout/files-panel'

vi.mock('@/components/layout/file-tree', () => ({
  FileTree: ({ showHidden }: { showHidden: boolean }) => (
    <p>{showHidden ? 'tree with hidden' : 'tree without hidden'}</p>
  ),
}))

function render(stored: Record<string, string> = {}) {
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored[key] ?? null } })
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <FilesPanel directory="/work/repo" onOpenFile={() => {}} />
    </QueryClientProvider>
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('FilesPanel', () => {
  it('starts open with hidden files shown', () => {
    const html = render()

    expect(html).toContain('tree with hidden')
    expect(html).toContain('title="Hide hidden files"')
    expect(html).toContain('Refresh files')
  })

  it('keeps hidden files off once turned off', () => {
    const html = render({ 'clara.showHiddenFiles': 'off' })

    expect(html).toContain('tree without hidden')
    expect(html).toContain('title="Show hidden files"')
  })

  it('drops the tree and its actions while collapsed', () => {
    const html = render({ 'clara.sidePanelAccordions': JSON.stringify({ files: false }) })

    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('tree with')
    expect(html).not.toContain('Refresh files')
  })
})
