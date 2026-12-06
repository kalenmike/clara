import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { TuiConfig } from '../types.ts'
import {
  configPath,
  defaultConfig,
  loadConfig,
  normalizeConfig,
  rememberPrompt,
  saveConfig,
  setLastAgent,
  setLastLocation,
  setLastModel,
  setLastProject,
  setLastThread,
} from './config.ts'

const cleanups: string[] = []

afterEach(() => {
  for (const directory of cleanups.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

function tempDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'clara-tui-config-'))
  cleanups.push(directory)
  return directory
}

function fullConfig(): TuiConfig {
  return {
    version: 2,
    spaceIDs: ['space-a', 'space-b'],
    activeSpaceID: 'space-b',
    lastProjectBySpace: { 'space-a': 'project-a' },
    lastLocationBySpace: { 'space-a': 'location-a' },
    lastThreadBySpace: { 'space-a': 'thread-a' },
    lastAgentByHarness: { harness: 'build' },
    lastModelByHarness: { harness: { id: 'model', providerID: 'provider', variant: 'high' } },
    promptHistory: ['first prompt', 'second prompt'],
  }
}

describe('defaultConfig', () => {
  it('starts empty at version 2', () => {
    expect(defaultConfig()).toEqual({
      version: 2,
      spaceIDs: [],
      lastProjectBySpace: {},
      lastLocationBySpace: {},
      lastThreadBySpace: {},
      lastAgentByHarness: {},
      lastModelByHarness: {},
      promptHistory: [],
    })
  })
})

describe('normalizeConfig', () => {
  it('returns defaults for corrupt input', () => {
    for (const value of [null, undefined, 42, 'nope', [], true]) {
      expect(normalizeConfig(value)).toEqual(defaultConfig())
    }
  })

  it('caps space IDs and drops invalid record entries', () => {
    const config = normalizeConfig({
      version: 9,
      spaceIDs: ['a', 'a', 3, '', 'b', 'c', 'd', 'e', 'f'],
      activeSpaceID: 'a',
      lastProjectBySpace: { a: 'p1', bad: 5 },
      lastAgentByHarness: { h: 'build', bad: null },
      lastModelByHarness: {
        bad: { id: 'model' },
        empty: { id: '', providerID: 'provider' },
        good: { id: 'model', providerID: 'provider', variant: 'high' },
        plain: { id: 'model', providerID: 'provider', variant: '' },
      },
      promptHistory: ['one', 'one', 3, '', 'two'],
    })

    expect(config.version).toBe(2)
    expect(config.spaceIDs).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(config.activeSpaceID).toBe('a')
    expect(config.lastProjectBySpace).toEqual({ a: 'p1' })
    expect(config.lastAgentByHarness).toEqual({ h: 'build' })
    expect(config.lastModelByHarness).toEqual({
      good: { id: 'model', providerID: 'provider', variant: 'high' },
      plain: { id: 'model', providerID: 'provider' },
    })
    expect(config.promptHistory).toEqual(['one', 'two'])
  })

  it('keeps only the last fifty unique prompts', () => {
    const prompts = Array.from({ length: 60 }, (_, index) => `prompt-${index}`)
    const config = normalizeConfig({ promptHistory: prompts })

    expect(config.promptHistory).toHaveLength(50)
    expect(config.promptHistory[0]).toBe('prompt-10')
    expect(config.promptHistory.at(-1)).toBe('prompt-59')
  })

  it('keeps a valid config intact', () => {
    const config = fullConfig()

    expect(normalizeConfig(config)).toEqual(config)
  })

  it('clears thread selections from a v1 config but keeps every other field', () => {
    const legacy = {
      version: 1,
      spaceIDs: ['space-a', 'space-b'],
      activeSpaceID: 'space-b',
      lastProjectBySpace: { 'space-a': 'project-a' },
      lastLocationBySpace: { 'space-a': 'location-a' },
      lastThreadBySpace: { 'space-a': 'adapter-session-a', 'space-b': 'adapter-session-b' },
      lastAgentByHarness: { harness: 'build' },
      lastModelByHarness: { harness: { id: 'model', providerID: 'provider' } },
      promptHistory: ['first prompt'],
    }

    const config = normalizeConfig(legacy)

    expect(config).toEqual({
      ...legacy,
      version: 2,
      lastThreadBySpace: {},
    })
  })
})

describe('configPath', () => {
  it('prefers CLARA_TUI_CONFIG', () => {
    expect(configPath({ CLARA_TUI_CONFIG: '/tmp/custom/tui.json' })).toBe('/tmp/custom/tui.json')
  })

  it('uses XDG_STATE_HOME when set', () => {
    expect(configPath({ XDG_STATE_HOME: '/tmp/state' })).toBe(
      join('/tmp/state', 'clara', 'tui.json')
    )
  })

  it('falls back to the home state directory', () => {
    const path = configPath({})
    expect(path.endsWith(join('.local', 'state', 'clara', 'tui.json'))).toBe(true)
  })
})

describe('loadConfig and saveConfig', () => {
  it('round-trips the config in a private directory and file', () => {
    const root = tempDirectory()
    const path = join(root, 'nested', 'tui.json')
    const config = fullConfig()

    const warnings = saveConfig(config, path)

    expect(warnings).toEqual([])
    expect(loadConfig(path)).toEqual(config)
    expect(readdirSync(join(root, 'nested'))).toEqual(['tui.json'])
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(statSync(join(root, 'nested')).mode & 0o777).toBe(0o700)
  })

  it('writes pretty JSON with a trailing newline', () => {
    const root = tempDirectory()
    const path = join(root, 'tui.json')

    saveConfig(fullConfig(), path)

    const raw = readFileSync(path, 'utf8')
    expect(raw.endsWith('\n')).toBe(true)
    expect(JSON.parse(raw)).toEqual(fullConfig())
  })

  it('replaces an existing file atomically', () => {
    const root = tempDirectory()
    const path = join(root, 'tui.json')

    saveConfig({ ...fullConfig(), spaceIDs: ['first'] }, path)
    saveConfig({ ...fullConfig(), spaceIDs: ['second'] }, path)

    expect(loadConfig(path).spaceIDs).toEqual(['second'])
    expect(readdirSync(root)).toEqual(['tui.json'])
  })

  it('returns defaults for a missing or corrupt file', () => {
    const root = tempDirectory()
    const path = join(root, 'tui.json')

    expect(loadConfig(path)).toEqual(defaultConfig())

    writeFileSync(path, '{ not json', 'utf8')
    expect(loadConfig(path)).toEqual(defaultConfig())
  })
})

describe('last-value helpers', () => {
  it('sets each key without dropping the others', () => {
    const base = defaultConfig()
    const next = setLastModel(
      setLastAgent(
        setLastThread(
          setLastLocation(setLastProject(base, 'space', 'project'), 'space', 'location'),
          'space',
          'thread'
        ),
        'harness',
        'build'
      ),
      'harness',
      { id: 'model', providerID: 'provider' }
    )

    expect(next).toEqual({
      ...base,
      lastProjectBySpace: { space: 'project' },
      lastLocationBySpace: { space: 'location' },
      lastThreadBySpace: { space: 'thread' },
      lastAgentByHarness: { harness: 'build' },
      lastModelByHarness: { harness: { id: 'model', providerID: 'provider' } },
    })
    expect(base.lastProjectBySpace).toEqual({})
  })
})

describe('rememberPrompt', () => {
  it('deduplicates and moves a repeated prompt to the end', () => {
    const once = rememberPrompt(defaultConfig(), 'one')
    const twice = rememberPrompt({ ...defaultConfig(), promptHistory: once }, 'two')
    const repeated = rememberPrompt({ ...defaultConfig(), promptHistory: twice }, 'one')

    expect(twice).toEqual(['one', 'two'])
    expect(repeated).toEqual(['two', 'one'])
  })

  it('ignores a blank prompt and returns the existing history', () => {
    const config = { ...defaultConfig(), promptHistory: ['kept'] }

    expect(rememberPrompt(config, '   ')).toEqual(['kept'])
  })

  it('keeps only the last fifty prompts', () => {
    let config = defaultConfig()
    for (let index = 0; index < 60; index += 1) {
      config = { ...config, promptHistory: rememberPrompt(config, `prompt-${index}`) }
    }

    expect(config.promptHistory).toHaveLength(50)
    expect(config.promptHistory[0]).toBe('prompt-10')
    expect(config.promptHistory.at(-1)).toBe('prompt-59')
  })
})
