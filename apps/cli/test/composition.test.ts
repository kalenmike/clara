import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolvePaths } from '../src/paths.ts'
import {
  compositionPath,
  defaultComposition,
  desiredAdapters,
  desiredRunners,
  desiredServices,
  parseComposition,
  readComposition,
  setAdapterIntent,
  setRunnerIntent,
  setServiceIntent,
  updateComposition,
  withAdapterIntent,
  writeComposition,
} from '../src/lifecycle/composition.ts'

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function tempSetup(): {
  paths: ReturnType<typeof resolvePaths>
  env: NodeJS.ProcessEnv
} {
  const root = mkdtempSync(join(tmpdir(), 'clara-composition-'))
  roots.push(root)
  const env: NodeJS.ProcessEnv = {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
    CLARA_CACHE_DIR: join(root, 'cache'),
  }
  return { paths: resolvePaths(env), env }
}

describe('composition store', () => {
  it('starts fresh with optional services, adapters, and runners off', () => {
    const { paths, env } = tempSetup()
    const composition = readComposition(paths, env)
    expect(composition).toEqual(defaultComposition())
    expect(desiredServices(composition)).toEqual(['hub'])
    expect(desiredAdapters(composition)).toEqual([])
    expect(desiredRunners(composition)).toEqual([])
  })

  it('validates schema and section values', () => {
    const base = defaultComposition()
    expect(parseComposition(base)).toEqual(base)
    expect(parseComposition({ schemaVersion: 2 })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, services: { hub: true } })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, services: { web: 'yes' } })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, adapters: { bogus: true } })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, runners: { other: true } })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, extra: true })).toBeUndefined()
    expect(parseComposition({ schemaVersion: 1, services: { panel: true } })).toEqual({
      ...base,
      services: { ...base.services, panel: true },
    })
  })

  it('keeps the other choices when an older file still names the retired voice service', () => {
    const parsed = parseComposition({
      schemaVersion: 1,
      services: { engine: true, web: true, voice: true },
    })
    expect(parsed?.services).toEqual({ engine: true, lab: false, panel: false, web: true })
  })

  it('writes atomically with owner-only permissions and validates writes', () => {
    const { paths, env } = tempSetup()
    writeComposition(
      paths,
      { ...defaultComposition(), services: { ...defaultComposition().services, web: true } },
      env
    )
    const file = compositionPath(paths, env)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(readdirSync(paths.configDir).some((name) => name.endsWith('.tmp'))).toBe(false)
    expect(readComposition(paths, env).services.web).toBe(true)
    expect(() =>
      writeComposition(paths, { ...defaultComposition(), schemaVersion: 9 as 1 }, env)
    ).toThrow('Invalid composition')
  })

  it('treats corrupt files as a fresh default composition', () => {
    const { paths, env } = tempSetup()
    writeComposition(paths, defaultComposition(), env)
    writeFileSync(compositionPath(paths, env), '{')
    expect(readComposition(paths, env)).toEqual(defaultComposition())
  })

  it('updates intent fields together and honors an explicit file override', () => {
    const { paths, env } = tempSetup()
    const file = join(paths.configDir, 'custom-composition.json')
    const customEnv = { ...env, CLARA_COMPOSITION_FILE: file }
    setServiceIntent(paths, 'panel', true, customEnv)
    setAdapterIntent(paths, 'claude', true, customEnv)
    setRunnerIntent(paths, 'hub', true, customEnv)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(saved.schemaVersion).toBe(1)

    updateComposition(paths, (current) => withAdapterIntent(current, 'opencode', true), customEnv)
    const composition = readComposition(paths, customEnv)
    expect(composition.services.panel).toBe(true)
    expect(composition.adapters).toEqual({
      opencode: true,
      claude: true,
      pi: false,
      antigravity: false,
      codex: false,
    })
    expect(composition.runners.hub).toBe(true)
  })
})
