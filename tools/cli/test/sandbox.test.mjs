import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import {
  buildImageArgs,
  createContainerArgs,
  devRegistryConfig,
  devStoreProblem,
  installCommand,
  parseStartArgs,
  registryListenAddress,
  resolveDisplay,
  wildcardCookies,
  x11Directory,
} from '../src/lib/sandbox.mjs'
import { parseConfiguredDevSource } from '../src/lib/test-release.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args, env = {}) {
  return spawnSync(process.execPath, [entry, 'sandbox', ...args], {
    encoding: 'utf8',
    env: { ...process.env, DISPLAY: ':3', XDG_RUNTIME_DIR: '/run/user/1000', ...env },
  })
}

function devSource(url, source = { publicKey: 'dev-key' }) {
  return parseConfiguredDevSource({ registries: { dev: { url, ...source } } })
}

it('start defaults to the dev registry and accepts --official', () => {
  expect(parseStartArgs([])).toEqual({
    official: false,
    fresh: false,
    rebuild: false,
    dryRun: false,
  })
  expect(parseStartArgs(['--official', '--fresh'])).toMatchObject({ official: true, fresh: true })
  expect(() => parseStartArgs(['--dev'])).toThrow(/sandbox start:/)
  expect(() => parseStartArgs(['extra'])).toThrow(/sandbox start:/)
})

it('resolves local displays only', () => {
  expect(resolveDisplay(':1.0')).toEqual({
    host: ':1.0',
    container: ':1',
    socket: '/tmp/.X11-unix/X1',
  })
  expect(() => resolveDisplay('')).toThrow(/DISPLAY is not set/)
  expect(() => resolveDisplay('localhost:10.0')).toThrow(/not a local X display/)
})

it('rewrites cookies to the wildcard family', () => {
  expect(wildcardCookies('0100 0004 host 0001 30\n\n0000 0004 ip 0001 30\n')).toBe(
    'ffff 0004 host 0001 30\nffff 0004 ip 0001 30\n'
  )
  expect(wildcardCookies('')).toBe('')
})

it('keeps the cookie in the user runtime directory', () => {
  expect(x11Directory({ XDG_RUNTIME_DIR: '/run/user/7' })).toBe('/run/user/7/clara-sandbox')
  expect(() => x11Directory({})).toThrow(/XDG_RUNTIME_DIR/)
})

it('runs without privileges, published ports, or more than one X socket', () => {
  const args = createContainerArgs({
    display: resolveDisplay(':0'),
    x11Dir: '/run/user/1000/clara-sandbox',
  })
  const text = args.join(' ')
  expect(text).not.toMatch(/--privileged|--cap-add|--publish|-p |--network/)
  const mounts = args.filter((arg) => arg.startsWith('type=bind'))
  expect(mounts).toHaveLength(2)
  expect(mounts.every((mount) => mount.endsWith(',readonly'))).toBe(true)
  expect(mounts[1]).toMatch(/target=\/tmp\/\.X11-unix\/X0,/)
})

it('mounts the dist directory for a dev registry the container serves', () => {
  const args = createContainerArgs({
    display: resolveDisplay(':0'),
    x11Dir: '/x',
    distDir: '/repo/dist',
  })
  expect(args).toContain('type=bind,source=/repo/dist,target=/mnt/clara-dist,readonly')
})

it('passes the host IDs to the image build and only pulls on --rebuild', () => {
  expect(buildImageArgs({ uid: 7, gid: 8 }).join(' ')).toMatch(/SANDBOX_UID=7 .*SANDBOX_GID=8 -$/)
  expect(buildImageArgs({ uid: 7, gid: 8 })).not.toContain('--no-cache')
  expect(buildImageArgs({ uid: 7, gid: 8, rebuild: true })).toContain('--no-cache')
})

it('seeds the dev source above official so the desktop app matches the command', () => {
  const { registries } = devRegistryConfig(devSource('http://localhost:8799/v1'))
  expect(Object.keys(registries)).toEqual(['official', 'dev'])
  expect(registries.dev).toEqual({
    url: 'http://localhost:8799/v1',
    priority: 1000,
    trusted: true,
    enabled: true,
    publicKey: 'dev-key',
  })
  expect(registries.official.priority).toBeLessThan(registries.dev.priority)
  expect(() => devRegistryConfig(devSource('http://localhost:8799/v1', {}))).toThrow(
    /no public key/
  )
})

it('listens on the loopback address and port of the dev URL', () => {
  expect(registryListenAddress(devSource('http://localhost:8799/v1'))).toBe('127.0.0.1:8799')
  expect(registryListenAddress(devSource('http://[::1]:9000/v1'))).toBe('[::1]:9000')
})

it('explains why a dev store cannot be installed', () => {
  const baseUrl = 'http://localhost:8799/v1'
  const install = { artifacts: { 'linux-x64': { url: `${baseUrl}/artifacts/core/clara.tar.gz` } } }
  expect(devStoreProblem({ install, hasDesktop: true, baseUrl })).toBeUndefined()
  expect(devStoreProblem({ hasDesktop: true, baseUrl })).toMatch(/no Clara command/)
  expect(devStoreProblem({ install, hasDesktop: false, baseUrl })).toMatch(/no desktop app/)
  expect(
    devStoreProblem({ install, hasDesktop: true, baseUrl: 'http://10.0.0.2:8799/v1' })
  ).toMatch(/different URL/)
})

it('prints the install command for each source', () => {
  expect(installCommand('http://localhost:8799/v1')).toBe(
    'curl -fsSL http://localhost:8799/v1/install | sh'
  )
  expect(installCommand()).toMatch(/^curl -fsSL https:\/\/[^ ]+\/install \| sh$/)
  expect(installCommand()).not.toMatch(/\/v1\//)
})

it('sandbox help documents the commands and the display warning', () => {
  const group = run(['--help'])
  expect(group.status, group.stderr).toBe(0)
  for (const name of ['start', 'shell', 'remove']) {
    expect(group.stdout).toMatch(new RegExp(`^ {2}${name}\\s+\\S`, 'm'))
  }
  const start = run(['start', '--help'])
  expect(start.stdout).toMatch(/--official/)
  expect(start.stdout).toMatch(/can see and control other windows/)
})

it('an official dry-run needs no dev registry', () => {
  const configDir = mkdtempSync(join(tmpdir(), 'clara-sandbox-config-'))
  try {
    const official = run(['start', '--official', '--dry-run'], { CLARA_CONFIG_DIR: configDir })
    expect(official.status, official.stderr).toBe(0)
    expect(official.stdout).toMatch(/docker run .*DISPLAY=:3/)
    expect(official.stdout).not.toMatch(/clara-dist/)

    const dev = run(['start', '--dry-run'], { CLARA_CONFIG_DIR: configDir })
    expect(dev.status).toBe(2)
    expect(dev.stderr).toMatch(/no registry source named "dev"/)
  } finally {
    rmSync(configDir, { recursive: true, force: true })
  }
})
