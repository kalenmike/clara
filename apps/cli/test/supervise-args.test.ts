import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePaths } from '../src/paths.ts'
import { updateComposition, withServiceIntent } from '../src/lifecycle/composition.ts'
import { superviseServices } from '../src/supervisor/args.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempSetup(): {
  paths: ReturnType<typeof resolvePaths>
  env: NodeJS.ProcessEnv
} {
  const root = mkdtempSync(join(tmpdir(), 'clara-supervise-args-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  }
  return { paths: resolvePaths(env), env }
}

describe('superviseServices', () => {
  it('boots the persisted desired composition when a login service names no targets', () => {
    const { paths, env } = tempSetup()
    expect(superviseServices([], { paths, env })).toEqual(['hub'])

    updateComposition(paths, (current) => withServiceIntent(current, 'engine', true), env)
    expect(superviseServices([], { paths, env })).toEqual(['hub', 'engine'])
  })

  it('honours explicit targets in either form', () => {
    expect(superviseServices(['--services=hub,engine'])).toEqual(['hub', 'engine'])
    expect(superviseServices(['hub', 'engine'])).toEqual(['hub', 'engine'])
    expect(superviseServices(['--services', 'hub'])).toEqual(['hub'])
  })

  it('keeps an explicit empty or unknown selection empty', () => {
    expect(superviseServices(['--services='])).toEqual([])
    expect(superviseServices(['--services'])).toEqual([])
    expect(superviseServices(['bogus'])).toEqual([])
  })

  it('ignores unrelated flags', () => {
    expect(superviseServices(['--no-color', 'lab'])).toEqual(['lab'])
  })
})
