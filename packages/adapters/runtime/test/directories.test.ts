import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createHostDirectory, listHostDirectories } from '../src/directories.ts'
import { AdapterError } from '../src/errors.ts'

const temps: string[] = []

function temp(prefix: string): string {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  temps.push(path)
  return path
}

afterEach(() => {
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true })
  }
})

function expectAdapterError(run: () => unknown, status: number, code: string): void {
  try {
    run()
  } catch (cause) {
    expect(cause).toBeInstanceOf(AdapterError)
    expect(cause).toMatchObject({ status, code })
    return
  }
  throw new Error('Expected an AdapterError')
}

describe('host directory helpers', () => {
  it('lists directories only, sorted case-insensitively, from an explicit path', () => {
    const home = temp('clara-dirs-home-')
    const root = temp('clara-dirs-root-')
    mkdirSync(join(root, 'Alpha'))
    mkdirSync(join(root, 'bravo'))
    mkdirSync(join(root, 'Charlie'))
    mkdirSync(join(root, 'delta'))
    mkdirSync(join(root, '.hidden'))
    mkdirSync(join(root, 'node_modules'))
    mkdirSync(join(root, 'dist'))
    writeFileSync(join(root, 'file.txt'), 'not a directory')
    const linked = temp('clara-dirs-linked-')
    symlinkSync(linked, join(root, 'linked'))
    symlinkSync(join(root, 'missing-target'), join(root, 'broken'))
    symlinkSync(join(root, 'file.txt'), join(root, 'file-link'))

    const listing = listHostDirectories({ path: root, home })

    expect(listing).toMatchObject({ path: root, parent: dirname(root), home })
    expect(listing.truncated).toBeUndefined()
    expect(listing.data.map((entry) => entry.name)).toEqual([
      '.hidden',
      'Alpha',
      'bravo',
      'Charlie',
      'delta',
      'dist',
      'linked',
      'node_modules',
    ])
    expect(listing.data.find((entry) => entry.name === 'linked')).toEqual({
      name: 'linked',
      path: join(root, 'linked'),
    })
  })

  it('caps a large listing at 500 entries and flags truncation', () => {
    const home = temp('clara-dirs-cap-home-')
    const root = temp('clara-dirs-cap-')
    for (let index = 0; index < 505; index += 1) {
      mkdirSync(join(root, `dir-${String(index).padStart(4, '0')}`))
    }

    const listing = listHostDirectories({ path: root, home })

    expect(listing.truncated).toBe(true)
    expect(listing.data).toHaveLength(500)
    expect(listing.data[0]?.name).toBe('dir-0000')
    expect(listing.data[499]?.name).toBe('dir-0499')
  })

  it('defaults to the injected home directory when no path is supplied', () => {
    const home = temp('clara-dirs-default-home-')
    mkdirSync(join(home, 'Projects'))
    mkdirSync(join(home, '.config'))

    const listing = listHostDirectories({ home })

    expect(listing.path).toBe(home)
    expect(listing.home).toBe(home)
    expect(listing.parent).toBe(dirname(home))
    expect(listing.data.map((entry) => entry.name)).toEqual(['.config', 'Projects'])
    expect(listHostDirectories({ home, path: '' })).toEqual(listing)

    const other = temp('clara-dirs-explicit-')
    mkdirSync(join(other, 'elsewhere'))
    const explicit = listHostDirectories({ home, path: other })
    expect(explicit.path).toBe(other)
    expect(explicit.home).toBe(home)
    expect(explicit.data).toEqual([{ name: 'elsewhere', path: join(other, 'elsewhere') }])
  })

  it('omits the parent at the filesystem root', () => {
    const home = temp('clara-dirs-root-home-')
    const listing = listHostDirectories({ path: '/', home })

    expect(listing.path).toBe('/')
    expect(listing).not.toHaveProperty('parent')
    expect(listing.home).toBe(home)
  })

  it('reports missing, non-directory, and invalid list targets', () => {
    const home = temp('clara-dirs-errors-home-')
    const root = temp('clara-dirs-errors-')
    writeFileSync(join(root, 'file.txt'), 'not a directory')

    expectAdapterError(
      () => listHostDirectories({ path: join(root, 'missing'), home }),
      404,
      'not_found'
    )
    expectAdapterError(
      () => listHostDirectories({ path: join(root, 'file.txt'), home }),
      400,
      'not_a_directory'
    )
    expectAdapterError(
      () => listHostDirectories({ path: join(root, 'file.txt', 'child'), home }),
      400,
      'not_a_directory'
    )
    expectAdapterError(
      () => listHostDirectories({ path: 'relative/path', home }),
      400,
      'invalid_path'
    )
  })

  it('creates a nested relative directory recursively and returns its canonical path', () => {
    const parent = temp('clara-dirs-create-')

    const created = createHostDirectory({ parent, path: 'work/app' })

    expect(created).toEqual({ name: 'app', path: join(parent, 'work', 'app') })
    expect(statSync(created.path).isDirectory()).toBe(true)

    const backslash = createHostDirectory({ parent, path: 'deep\\nested\\dir' })
    expect(backslash).toEqual({ name: 'dir', path: join(parent, 'deep', 'nested', 'dir') })
    expect(statSync(backslash.path).isDirectory()).toBe(true)
  })

  it('allows existing intermediate directories while creating the missing tail', () => {
    const parent = temp('clara-dirs-intermediate-')
    mkdirSync(join(parent, 'work'))

    const created = createHostDirectory({ parent, path: 'work/app/module' })

    expect(created).toEqual({ name: 'module', path: join(parent, 'work', 'app', 'module') })
    expect(statSync(created.path).isDirectory()).toBe(true)
  })

  it('rejects an existing final directory or file', () => {
    const parent = temp('clara-dirs-existing-')
    mkdirSync(join(parent, 'existing'))
    writeFileSync(join(parent, 'file.txt'), 'file')

    expectAdapterError(
      () => createHostDirectory({ parent, path: 'existing' }),
      409,
      'already_exists'
    )
    expectAdapterError(
      () => createHostDirectory({ parent, path: 'file.txt' }),
      409,
      'already_exists'
    )
  })

  it('rejects invalid and traversal relative paths', () => {
    const parent = temp('clara-dirs-invalid-')

    for (const path of [
      '',
      '.',
      '..',
      'a/./b',
      'a/../b',
      'a\\..\\b',
      'a//b',
      '/absolute',
      'a/',
      '\\absolute',
      'a\0b',
      'C:\\absolute',
    ]) {
      expectAdapterError(() => createHostDirectory({ parent, path }), 400, 'invalid_path')
    }
  })

  it('validates the parent directory', () => {
    const root = temp('clara-dirs-parent-')
    writeFileSync(join(root, 'file.txt'), 'file')

    expectAdapterError(
      () => createHostDirectory({ parent: 'relative', path: 'child' }),
      400,
      'invalid_path'
    )
    expectAdapterError(
      () => createHostDirectory({ parent: '', path: 'child' }),
      400,
      'invalid_path'
    )
    expectAdapterError(
      () => createHostDirectory({ parent: join(root, 'missing'), path: 'child' }),
      404,
      'not_found'
    )
    expectAdapterError(
      () => createHostDirectory({ parent: join(root, 'file.txt'), path: 'child' }),
      400,
      'not_a_directory'
    )
    expectAdapterError(
      () => createHostDirectory({ parent: join(root, 'file.txt', 'nested'), path: 'child' }),
      400,
      'not_a_directory'
    )
  })
})
