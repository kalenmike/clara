import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adapterPaths } from '../src/paths'
import { clearAdapterPid, installAdapterService, writeAdapterPid } from '../src/service'

vi.mock('node:child_process', () => ({
  execFile: () => {
    throw new Error('execFile is not used in these tests')
  },
  spawnSync: () => ({ status: 0 }),
  spawn: () => {
    throw new Error('spawn is not used in these tests')
  },
}))

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function paths() {
  const root = mkdtempSync(join(tmpdir(), 'clara-adapter-service-'))
  roots.push(root)
  return adapterPaths('opencode', {
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_DATA_HOME: join(root, 'data'),
  })
}

function setEnv(values: Record<string, string | undefined>): () => void {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  return () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

function setPlatform(platform: NodeJS.Platform): () => void {
  const previous = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  return () => {
    if (previous) Object.defineProperty(process, 'platform', previous)
  }
}

describe('adapter pid ownership', () => {
  it('clears the pid file only for the process that wrote it', () => {
    const adapter = paths()
    writeAdapterPid(adapter, 4242)
    expect(existsSync(adapter.pidPath)).toBe(true)

    clearAdapterPid(adapter, 5252)
    expect(existsSync(adapter.pidPath)).toBe(true)

    clearAdapterPid(adapter, 4242)
    expect(existsSync(adapter.pidPath)).toBe(false)
  })
})

describe('adapter service log destination', () => {
  it('appends systemd output to the adapter log and creates its directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-adapter-service-'))
    roots.push(root)
    const restorePlatform = setPlatform('linux')
    const restoreEnv = setEnv({
      HOME: join(root, 'home'),
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_DATA_HOME: join(root, 'data'),
      XDG_RUNTIME_DIR: join(root, 'run'),
    })
    try {
      const adapter = adapterPaths('opencode', {
        XDG_CONFIG_HOME: join(root, 'config'),
        XDG_DATA_HOME: join(root, 'data'),
      })
      const result = installAdapterService({
        name: 'opencode',
        label: 'OpenCode',
        entry: '/opt/clara/clara-adapter-opencode',
        paths: adapter,
      })
      expect(result.service).toBe('systemd')
      expect(result.unitPath).toBe(
        join(root, 'config', 'systemd', 'user', 'clara-adapter-opencode.service')
      )
      if (!result.unitPath) throw new Error('systemd unit path is missing')
      const unit = readFileSync(result.unitPath, 'utf8')
      expect(unit).toContain(`StandardOutput=append:${adapter.logPath}`)
      expect(unit).toContain(`StandardError=append:${adapter.logPath}`)
      expect(existsSync(dirname(adapter.logPath))).toBe(true)
    } finally {
      restoreEnv()
      restorePlatform()
    }
  })

  it('sets launch agent output paths to the adapter log and creates its directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'clara-adapter-service-'))
    roots.push(root)
    const restorePlatform = setPlatform('darwin')
    const restoreEnv = setEnv({
      HOME: join(root, 'home'),
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_DATA_HOME: join(root, 'data'),
    })
    try {
      const adapter = adapterPaths('opencode', {
        XDG_CONFIG_HOME: join(root, 'config'),
        XDG_DATA_HOME: join(root, 'data'),
      })
      const result = installAdapterService({
        name: 'opencode',
        label: 'OpenCode',
        entry: '/opt/clara/clara-adapter-opencode',
        paths: adapter,
      })
      expect(result.service).toBe('launchd')
      expect(result.unitPath).toBe(
        join(root, 'home', 'Library', 'LaunchAgents', 'ai.clara.adapter-opencode.plist')
      )
      if (!result.unitPath) throw new Error('launch agent path is missing')
      const plist = readFileSync(result.unitPath, 'utf8')
      expect(plist).toContain(`<key>StandardOutPath</key><string>${adapter.logPath}</string>`)
      expect(plist).toContain(`<key>StandardErrorPath</key><string>${adapter.logPath}</string>`)
      expect(existsSync(dirname(adapter.logPath))).toBe(true)
    } finally {
      restoreEnv()
      restorePlatform()
    }
  })
})
