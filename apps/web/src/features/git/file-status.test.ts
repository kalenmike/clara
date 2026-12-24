import { describe, expect, it } from 'vitest'
import type { ClaraVcsFileStatus } from '@clara/api-contract'
import { isHiddenPath, treeStatuses } from '@/features/git/file-status'

function change(file: string, status: ClaraVcsFileStatus['status']): ClaraVcsFileStatus {
  return { file, status, additions: 1, deletions: 0 }
}

describe('treeStatuses', () => {
  it('marks files and every folder above them', () => {
    const { files, folders } = treeStatuses(
      [change('src/app/main.ts', 'modified'), change('src/new/a.ts', 'added')],
      true
    )

    expect(Object.fromEntries(files)).toEqual({
      'src/app/main.ts': 'modified',
      'src/new/a.ts': 'added',
    })
    expect(Object.fromEntries(folders)).toEqual({
      src: 'modified',
      'src/app': 'modified',
      'src/new': 'added',
    })
  })

  it('leaves out deleted files, which the tree cannot show', () => {
    const { files, folders } = treeStatuses([change('src/old.ts', 'deleted')], true)

    expect(files.size).toBe(0)
    expect(folders.size).toBe(0)
  })

  it('leaves out hidden changes while hidden files are off', () => {
    const changes = [change('packages/a/.env.example', 'modified')]

    expect(treeStatuses(changes, true).folders.size).toBe(2)
    expect(treeStatuses(changes, false).folders.size).toBe(0)
  })
})

describe('isHiddenPath', () => {
  it.each([
    ['.gitignore', true],
    ['.github/workflows/ci.yml', true],
    ['src/.env', true],
    ['src/app.config.ts', false],
  ])('%s is %s', (path, hidden) => {
    expect(isHiddenPath(path)).toBe(hidden)
  })
})
