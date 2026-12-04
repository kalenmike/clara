import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AdapterError } from '../src/errors.ts'
import { MAX_READ_BYTES, listDirectory, readTextFile } from '../src/files.ts'

function workspace() {
  const directory = mkdtempSync(join(tmpdir(), 'clara-files-'))
  mkdirSync(join(directory, 'src'))
  mkdirSync(join(directory, 'node_modules'))
  writeFileSync(join(directory, '.env'), 'TOKEN=1\n')
  writeFileSync(join(directory, 'readme.md'), 'hello\n')
  writeFileSync(join(directory, 'src', 'app.ts'), 'export const app = true\n')
  writeFileSync(join(directory, 'node_modules', 'skip.js'), 'skip\n')
  return directory
}

describe('file browser helpers', () => {
  it('lists directories first with workspace-relative paths', () => {
    const directory = workspace()
    const { entries, truncated } = listDirectory({ directory })
    expect(truncated).toBe(false)
    expect(entries.map((entry) => entry.path)).toEqual(['src', '.env', 'readme.md'])
    expect(entries[0]).toMatchObject({ name: 'src', type: 'directory' })
    expect(entries[1]).toMatchObject({ name: '.env', type: 'file' })
  })

  it('lists a subdirectory and hides heavy build folders', () => {
    const directory = workspace()
    const { entries } = listDirectory({ directory, path: 'src' })
    expect(entries).toEqual([{ name: 'app.ts', path: 'src/app.ts', type: 'file', size: 24 }])
  })

  it('rejects paths that escape the workspace', () => {
    const directory = workspace()
    expect(() => listDirectory({ directory, path: '../' })).toThrow(AdapterError)
    expect(() => readTextFile({ directory, path: '/etc/hosts' })).toThrow(AdapterError)
  })

  it('skips a symlink that points outside the workspace', () => {
    const directory = workspace()
    const outside = mkdtempSync(join(tmpdir(), 'clara-outside-'))
    writeFileSync(join(outside, 'secret.txt'), 'secret\n')
    symlinkSync(outside, join(directory, 'escape'))
    expect(listDirectory({ directory }).entries.map((entry) => entry.name)).not.toContain('escape')
    expect(() => readTextFile({ directory, path: 'escape/secret.txt' })).toThrow(AdapterError)
  })

  it('reads text and reports the canonical relative path', () => {
    const directory = workspace()
    expect(readTextFile({ directory, path: 'src/app.ts' })).toEqual({
      path: 'src/app.ts',
      content: 'export const app = true\n',
      size: 24,
      truncated: false,
      binary: false,
    })
  })

  it('caps a large file and flags the truncation', () => {
    const directory = workspace()
    writeFileSync(join(directory, 'large.txt'), 'a'.repeat(MAX_READ_BYTES + 10))
    const file = readTextFile({ directory, path: 'large.txt' })
    expect(file.truncated).toBe(true)
    expect(file.content).toHaveLength(MAX_READ_BYTES)
  })

  it('does not return the body of a binary file', () => {
    const directory = workspace()
    writeFileSync(join(directory, 'image.bin'), Buffer.from([0, 1, 2, 3]))
    expect(readTextFile({ directory, path: 'image.bin' })).toMatchObject({
      binary: true,
      content: '',
    })
  })

  it('rejects reading a directory', () => {
    const directory = workspace()
    expect(() => readTextFile({ directory, path: 'src' })).toThrow(AdapterError)
  })
})
