import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { installOpenCode, uninstallOpenCode } from '../src/binding.ts'
import { opencodePaths } from '../src/opencode-paths.ts'
import { openCodePluginRoot } from '../src/package-paths.ts'
import {
  installOpenCodePluginEntry,
  openCodePluginConfigured,
  readAdapterPluginPath,
  removeOpenCodePluginEntry,
} from '../src/plugin-config.ts'

const roots: string[] = []
let previousXDG: string | undefined

function scratch(config?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-plugin-config-'))
  roots.push(root)
  const path = join(root, 'opencode.json')
  if (config !== undefined) writeFileSync(path, JSON.stringify(config, null, 2))
  return path
}

/** Point the OpenCode paths at a scratch config home for one test. */
function opencodeHome() {
  previousXDG = process.env.XDG_CONFIG_HOME
  const root = mkdtempSync(join(tmpdir(), 'clara-opencode-home-'))
  roots.push(root)
  process.env.XDG_CONFIG_HOME = root
  return opencodePaths()
}

afterEach(() => {
  if (previousXDG === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = previousXDG
  previousXDG = undefined
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('OpenCode plugin config', () => {
  it('creates the config and registers the plugin directory', () => {
    const path = scratch()
    const plugin = '/opt/clara/adapters/opencode/0.1.0/plugin'

    expect(installOpenCodePluginEntry({ configPath: path, pluginPath: plugin })).toBe(true)

    const config = JSON.parse(readFileSync(path, 'utf8'))
    expect(config.plugins).toEqual([plugin])
    expect(openCodePluginConfigured(path, plugin)).toBe(true)
  })

  it('keeps unrelated plugins and replaces the previous install entry', () => {
    const previous = '/opt/clara/adapters/opencode/0.1.0/plugin'
    const current = '/opt/clara/adapters/opencode/0.2.0/plugin'
    const path = scratch({ plugins: ['opencode-notifier', previous], theme: 'dark' })

    installOpenCodePluginEntry({
      configPath: path,
      pluginPath: current,
      previousPath: previous,
    })

    const config = JSON.parse(readFileSync(path, 'utf8'))
    expect(config.plugins).toEqual(['opencode-notifier', current])
    expect(config.theme).toBe('dark')
    expect(openCodePluginConfigured(path, previous)).toBe(false)
    expect(openCodePluginConfigured(path, current)).toBe(true)
  })

  it('does not duplicate an entry that is already registered', () => {
    const plugin = '/opt/clara/adapters/opencode/0.1.0/plugin'
    const path = scratch({ plugins: [plugin] })

    installOpenCodePluginEntry({ configPath: path, pluginPath: plugin })

    const config = JSON.parse(readFileSync(path, 'utf8'))
    expect(config.plugins).toEqual([plugin])
  })

  it('removes the entry and leaves an empty plugins list out of the config', () => {
    const plugin = '/opt/clara/adapters/opencode/0.1.0/plugin'
    const path = scratch({ plugins: [plugin] })

    expect(removeOpenCodePluginEntry(path, plugin)).toBe(true)

    const config = JSON.parse(readFileSync(path, 'utf8'))
    expect(config.plugins).toBeUndefined()
  })

  it('replaces an unrecorded Clara plugin entry from a manual repair', () => {
    const manual = '/opt/clara/adapters/opencode/0.0.9/plugin'
    const current = '/opt/clara/adapters/opencode/0.1.0/plugin'
    const path = scratch({ plugins: ['opencode-notifier', manual] })

    installOpenCodePluginEntry({ configPath: path, pluginPath: current })

    const config = JSON.parse(readFileSync(path, 'utf8'))
    expect(config.plugins).toEqual(['opencode-notifier', current])
  })

  it('reads the plugin path recorded by the last install', () => {
    const plugin = '/opt/clara/adapters/opencode/0.1.0/plugin'
    const path = scratch({ runner: { enabled: false }, plugin })

    expect(readAdapterPluginPath(path)).toBe(plugin)
    expect(readAdapterPluginPath(scratch())).toBeUndefined()
  })
})

describe('OpenCode plugin registration', () => {
  const input = { force: false, mcp: false, url: 'http://127.0.0.1:8789' }

  it('registers a fresh install once and leaves no plugins-directory link', () => {
    const paths = opencodeHome()
    const target = openCodePluginRoot()

    const result = installOpenCode(input)

    const config = JSON.parse(readFileSync(paths.config, 'utf8'))
    expect(config.plugins).toEqual([target])
    expect(() => lstatSync(paths.plugin)).toThrow()
    expect(result.actions).toContain(`register plugin ${target} in ${paths.config}`)
    expect(result.actions.some((action) => action.startsWith('link plugin'))).toBe(false)
    expect(result.warnings).toEqual([])
  })

  it('removes the legacy link when upgrading an install that has both registrations', () => {
    const paths = opencodeHome()
    const target = openCodePluginRoot()
    mkdirSync(dirname(paths.plugin), { recursive: true })
    symlinkSync(target, paths.plugin, 'dir')
    writeFileSync(paths.config, JSON.stringify({ plugins: [target], theme: 'dark' }))
    writeFileSync(paths.adapterConfig, JSON.stringify({ plugin: target }))

    const result = installOpenCode(input)

    const config = JSON.parse(readFileSync(paths.config, 'utf8'))
    expect(config.plugins).toEqual([target])
    expect(config.theme).toBe('dark')
    expect(() => lstatSync(paths.plugin)).toThrow()
    expect(result.actions).toContain(`remove legacy plugin link ${paths.plugin}`)
    expect(result.warnings).toEqual([])
  })

  it('keeps the link as a fallback when the config cannot be written', () => {
    const paths = opencodeHome()
    const target = openCodePluginRoot()
    mkdirSync(dirname(paths.config), { recursive: true })
    writeFileSync(paths.config, '{ "plugins": [')

    const result = installOpenCode(input)

    expect(lstatSync(paths.plugin).isSymbolicLink()).toBe(true)
    expect(result.actions).toContain(`link plugin ${paths.plugin} -> ${target}`)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain(
      `Could not register the Clara policy plugin in ${paths.config}`
    )
  })

  it('keeps a real plugin directory and warns instead of deleting it', () => {
    const paths = opencodeHome()
    const target = openCodePluginRoot()
    mkdirSync(paths.plugin, { recursive: true })

    const result = installOpenCode(input)

    expect(lstatSync(paths.plugin).isDirectory()).toBe(true)
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toContain('is not a link created by this installer')
    expect(JSON.parse(readFileSync(paths.config, 'utf8')).plugins).toEqual([target])
  })

  it('removes both the config entry and the generated link on uninstall', () => {
    const paths = opencodeHome()
    const target = openCodePluginRoot()
    installOpenCode(input)
    mkdirSync(dirname(paths.plugin), { recursive: true })
    symlinkSync(target, paths.plugin, 'dir')

    const actions = uninstallOpenCode({ force: false })

    expect(() => lstatSync(paths.plugin)).toThrow()
    expect(JSON.parse(readFileSync(paths.config, 'utf8')).plugins).toBeUndefined()
    expect(actions).toContain(`remove plugin ${target} from ${paths.config}`)
    expect(() => lstatSync(paths.adapterConfig)).toThrow()
  })
})
