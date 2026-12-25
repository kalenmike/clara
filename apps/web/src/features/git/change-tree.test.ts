import type { ClaraVcsFileStatus } from '@clara/api-contract'
import { describe, expect, it } from 'vitest'
import { changeTree, filterChanges } from '@/features/git/change-tree'

function change(
  file: string,
  status: ClaraVcsFileStatus['status'] = 'modified'
): ClaraVcsFileStatus {
  return { file, status, additions: 1, deletions: 0 }
}

describe('changeTree', () => {
  it('builds only the folders that lead to changes, keeping deleted files', () => {
    const root = changeTree([
      change('README.md'),
      change('src/ui/a.ts'),
      change('src/gone.ts', 'deleted'),
      change('.github/ci.yml'),
    ])

    expect(root.files.map((file) => file.file)).toEqual(['README.md'])
    expect(root.folders.map((folder) => folder.path)).toEqual(['.github', 'src'])
    const src = root.folders[1]!
    expect(src.files.map((file) => file.status)).toEqual(['deleted'])
    expect(src.folders).toMatchObject([{ name: 'ui', path: 'src/ui' }])
  })

  it('is empty without changes', () => {
    expect(changeTree([])).toMatchObject({ folders: [], files: [] })
  })
})

describe('filterChanges', () => {
  it('sorts by path and matches any part of it, ignoring case', () => {
    const changes = [change('src/b.ts'), change('docs/a.md'), change('src/A.ts')]

    expect(filterChanges(changes, '').map((file) => file.file)).toEqual([
      'docs/a.md',
      'src/A.ts',
      'src/b.ts',
    ])
    expect(filterChanges(changes, ' SRC/a ').map((file) => file.file)).toEqual(['src/A.ts'])
  })
})
