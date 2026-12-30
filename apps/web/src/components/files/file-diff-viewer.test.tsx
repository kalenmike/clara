import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ClaraFileDiff } from '@clara/api-contract'
import { TooltipProvider } from '@clara/ui/components/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileDiffViewer } from '@/components/files/file-diff-viewer'

const git = vi.hoisted(() => ({
  file: undefined as ClaraFileDiff | null | undefined,
  error: null as Error | null,
  current: undefined as { content: string; binary: boolean; truncated: boolean } | undefined,
}))

vi.mock('@/features/files/use-files', () => ({
  useFileRead: (_directory: string, _path: string, _harness: undefined, enabled: boolean) => ({
    data: enabled ? git.current : undefined,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/features/git/use-git', () => ({
  changesBaseRef: () => 'abc1234',
  useVcsSummary: () => ({ data: {}, error: null, isFetching: false }),
  useFileDiff: () => ({ data: git.file, error: git.error, isFetching: false }),
}))

const HEADER = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n'

function entry(patch: string, over: Partial<ClaraFileDiff> = {}): ClaraFileDiff {
  return { file: 'src/a.ts', patch, additions: 1, deletions: 1, status: 'modified', ...over }
}

function render() {
  return renderToStaticMarkup(
    <TooltipProvider>
      <QueryClientProvider client={new QueryClient()}>
        <FileDiffViewer directory="/repo" path="src/a.ts" onViewFile={vi.fn()} onClose={vi.fn()} />
      </QueryClientProvider>
    </TooltipProvider>
  )
}

beforeEach(() => {
  git.file = undefined
  git.error = null
  git.current = undefined
})

describe('FileDiffViewer', () => {
  it('shows removed and added lines with a way to the whole file', () => {
    git.file = entry(`${HEADER}@@ -1,2 +1,2 @@\n same\n-before\n+after\n`)
    const html = render()

    expect(html).toMatch(/bg-rose[^>]*>.*before/)
    expect(html).toMatch(/bg-emerald[^>]*>.*after/)
    expect(html).toContain('View file')
    expect(html).toContain('Modified')
  })

  it('offers the hidden lines once the file is read', () => {
    git.file = entry(`${HEADER}@@ -3 +3 @@\n-before\n+after\n`)
    expect(render()).not.toContain('Expand all')

    git.current = { content: 'one\ntwo\nafter\nfour\n', binary: false, truncated: false }
    const html = render()
    expect(html).toContain('Expand all')
    expect(html).toContain('Show 2 hidden lines')
    expect(html).toContain('Show 1 hidden line<')
  })

  it('shows a deleted file without offering to open it', () => {
    git.file = entry(
      'diff --git a/src/a.ts b/src/a.ts\ndeleted file mode 100644\n--- a/src/a.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n',
      { status: 'deleted', additions: 0 }
    )
    const html = render()

    expect(html).toContain('gone')
    expect(html).toContain('Deleted')
    expect(html).not.toContain('View file')
  })

  it('explains a cut patch and a change without text', () => {
    git.file = entry(`${HEADER}@@ -1,9 +1,9 @@\n same\n-before`)
    expect(render()).toContain('may be too large')

    git.file = entry('diff --git a/src/a.ts b/src/a.ts\nBinary files differ\n', {
      additions: 0,
      deletions: 0,
    })
    expect(render()).toContain('The file is binary, empty')
  })

  it('separates loading, unchanged, and failed', () => {
    expect(render()).toContain('Loading changes')

    git.file = null
    expect(render()).toContain('No changes in this file')

    git.file = undefined
    git.error = new Error('hub unreachable')
    const html = render()
    expect(html).toContain('hub unreachable')
    expect(html).toContain('Retry')
  })
})
