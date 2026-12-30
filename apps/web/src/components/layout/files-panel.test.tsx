import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FilesPanel } from '@/components/layout/files-panel'

vi.mock('@/components/layout/file-tree', () => ({
  FileTree: ({ showHidden }: { showHidden: boolean }) => (
    <p>{showHidden ? 'tree with hidden' : 'tree without hidden'}</p>
  ),
}))

vi.mock('@/components/layout/changes-tree', () => ({
  ChangesTree: ({ flat }: { flat: boolean }) => <p>{flat ? 'flat changes' : 'nested changes'}</p>,
}))

const git = vi.hoisted(() => ({ summary: {} as object | null | undefined }))

vi.mock('@/features/git/use-git', () => ({ useVcsSummary: () => ({ data: git.summary }) }))

function render(stored: Record<string, string> = {}) {
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored[key] ?? null } })
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <FilesPanel directory="/work/repo" onOpenFile={() => {}} />
    </QueryClientProvider>
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  git.summary = {}
})

describe('FilesPanel', () => {
  it('starts open with hidden files shown', () => {
    const html = render()

    expect(html).toContain('tree with hidden')
    expect(html).toContain('title="Hide hidden files"')
    expect(html).toContain('Refresh files')
    expect(html).toContain('data-navigation-disclosure=""')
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

  it('offers the changes view in a repository only', () => {
    expect(render()).toContain('title="Show only changes"')
    expect(render()).not.toContain('Flat list')

    git.summary = null
    const html = render({ 'clara.filesChangesView': 'on' })
    expect(html).toContain('tree with hidden')
    expect(html).not.toContain('Changes only')
  })

  it('swaps the hidden toggle for the flat one in the changes view', () => {
    const html = render({ 'clara.filesChangesView': 'on' })

    expect(html).toContain('nested changes')
    expect(html).toContain('title="Show all files"')
    expect(html).toContain('title="Show as flat list"')
    expect(html).not.toContain('Show hidden files')
  })

  it('remembers the flat list and keeps the view while git loads', () => {
    git.summary = undefined
    const html = render({ 'clara.filesChangesView': 'on', 'clara.filesChangesFlat': 'on' })

    expect(html).toContain('flat changes')
    expect(html).toContain('title="Show as tree"')
  })
})
