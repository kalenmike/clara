import { renderToStaticMarkup } from 'react-dom/server'
import type { ClaraVcsFileStatus } from '@clara/api-contract'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileTree } from '@/components/layout/file-tree'

const TREE: Record<string, { path: string; name: string; type: 'file' | 'directory' }[]> = {
  '': [
    { path: '.github', name: '.github', type: 'directory' },
    { path: 'src', name: 'src', type: 'directory' },
    { path: 'docs', name: 'docs', type: 'directory' },
    { path: 'README.md', name: 'README.md', type: 'file' },
  ],
  src: [
    { path: 'src/main.ts', name: 'main.ts', type: 'file' },
    { path: 'src/new.ts', name: 'new.ts', type: 'file' },
  ],
}

const git = vi.hoisted(() => ({
  repository: true,
  changes: [] as ClaraVcsFileStatus[],
}))

vi.mock('@/features/files/use-files', () => ({
  relativeFilePath: (_directory: string, path: string) => path,
  useFileFind: () => ({ data: [] }),
  useFileList: (_directory: string, path: string) => ({
    data: { entries: TREE[path] ?? [], truncated: false },
  }),
}))

vi.mock('@/features/git/use-git', () => ({
  changesBaseRef: () => 'main',
  useVcsSummary: () => ({ data: git.repository ? {} : undefined }),
  useGitChanges: (
    _directory: string,
    _base: string | undefined,
    _harness: string | undefined,
    { enabled }: { enabled: boolean }
  ) => ({ data: enabled ? git.changes : undefined }),
}))

function change(file: string, status: ClaraVcsFileStatus['status']): ClaraVcsFileStatus {
  return { file, status, additions: 1, deletions: 0 }
}

function render(selected?: string, showHidden = true) {
  return renderToStaticMarkup(
    <FileTree
      directory="/work/repo"
      selected={selected}
      showHidden={showHidden}
      onOpen={() => {}}
    />
  )
}

beforeEach(() => {
  git.repository = true
  git.changes = []
})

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

  it('marks folders as disclosures while every file row is a navigation item', () => {
    const html = render()
    const readme = html.match(/<button[^>]*title="README\.md"[^>]*>/)?.[0] ?? ''

    expect(html.match(/data-navigation-disclosure=""/g)).toHaveLength(3)
    expect(readme).not.toContain('data-navigation-disclosure')
    expect(readme).toContain('data-navigation-item=""')
  })

  it('lists dot folders only while hidden files are shown', () => {
    expect(render()).toContain('.github')
    expect(render(undefined, false)).not.toContain('.github')
    expect(render(undefined, false)).toContain('README.md')
  })

  it('colors changed files and the folder that leads to them', () => {
    git.changes = [change('src/main.ts', 'modified'), change('src/new.ts', 'added')]
    const html = render('src/main.ts')

    expect(html).toMatch(/text-amber[^>]*>main\.ts</)
    expect(html).toMatch(/text-emerald[^>]*>new\.ts</)
    expect(html).toMatch(/text-amber[^>]*>src</)
    expect(html.match(/title="Contains changes"/g)).toHaveLength(1)
    expect(html).not.toMatch(/text-(amber|emerald)[^>]*>(docs|README\.md)</)
  })

  it('marks nothing for deleted files or outside a repository', () => {
    git.changes = [change('src/gone.ts', 'deleted')]
    expect(render()).not.toContain('Contains changes')

    git.changes = [change('README.md', 'modified')]
    git.repository = false
    expect(render()).not.toContain('Modified')
  })
})
