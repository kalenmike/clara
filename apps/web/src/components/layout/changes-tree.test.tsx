import { renderToStaticMarkup } from 'react-dom/server'
import type { ClaraVcsFileStatus } from '@clara/api-contract'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChangesTree } from '@/components/layout/changes-tree'

const git = vi.hoisted(() => ({
  changes: undefined as ClaraVcsFileStatus[] | undefined,
  error: null as Error | null,
}))

vi.mock('@/features/git/use-git', () => ({
  changesBaseRef: () => 'abc1234',
  useVcsSummary: () => ({ data: {}, error: null }),
  useGitChanges: () => ({ data: git.changes, error: git.error, refetch: vi.fn() }),
}))

function render(flat = false, selected?: string) {
  return renderToStaticMarkup(
    <ChangesTree directory="/repo" flat={flat} selected={selected} onOpen={() => {}} />
  )
}

beforeEach(() => {
  git.error = null
  git.changes = [
    { file: 'src/ui/a.ts', status: 'modified', additions: 3, deletions: 2 },
    { file: 'src/gone.ts', status: 'deleted', additions: 0, deletions: 7 },
    { file: '.env.example', status: 'added', additions: 1, deletions: 0 },
  ]
})

describe('ChangesTree', () => {
  it('opens every folder down to the changes, with deleted and dot files', () => {
    const html = render(false, 'src/ui/a.ts')

    expect(html.match(/aria-expanded="true"/g)).toHaveLength(2)
    expect(html).toMatch(/text-rose[^>]*>gone\.ts</)
    expect(html).toContain('title="Deleted"')
    expect(html).toContain('.env.example')
    expect(html).toContain('+3')
    expect(html).toContain('−7')
    expect(html.match(/aria-current="true"/g)).toHaveLength(1)
  })

  it('lists files without folder rows when flat, naming each folder', () => {
    const html = render(true)

    expect(html).not.toContain('aria-expanded="')
    expect(html).not.toContain('data-navigation-disclosure')
    expect(html).toMatch(/>src\/ui</)
    expect(html.indexOf('gone.ts')).toBeLessThan(html.indexOf('a.ts'))
  })

  it('marks folder triggers as navigation disclosures', () => {
    const html = render(false)

    expect(html.match(/data-navigation-disclosure=""/g)).toHaveLength(2)
  })

  it('says when the list may be cut', () => {
    expect(render()).not.toContain('More may have changed')
    const many = (additions: number) =>
      Array.from({ length: 200 }, (_, index) => ({
        file: `f${index}`,
        status: 'added' as const,
        additions,
        deletions: 0,
      }))
    git.changes = many(0)
    expect(render()).not.toContain('More may have changed')
    git.changes = many(1)
    expect(render()).toContain('More may have changed')
  })

  it('shows empty and failed states', () => {
    git.changes = []
    expect(render()).toContain('No changes.')

    git.changes = undefined
    git.error = new Error('hub unreachable')
    expect(render()).toContain('hub unreachable')
  })
})
