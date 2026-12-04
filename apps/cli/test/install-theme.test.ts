import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '@clara/registry'
import { runInstallCommand } from '../src/commands/install.ts'
import { readCliRegistryConfig, writeCliRegistryConfig } from '../src/registry/config.ts'
import { resolvePaths } from '../src/paths.ts'

const roots: string[] = []
const originalConfigDir = process.env.CLARA_CONFIG_DIR
const originalCacheDir = process.env.CLARA_CACHE_DIR
const originalPublicKey = process.env.CLARA_RELEASE_PUBLIC_KEY

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-theme-install-'))
  roots.push(root)
  return root
}

type Ref = { url: string; sha256: string }

function writeThemeRegistry(root: string, theme: unknown): void {
  const v1 = join(root, 'v1')
  const write = (path: string, value: unknown): Ref => {
    const bytes = Buffer.from(JSON.stringify(value))
    const file = join(v1, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    return { url: `/v1/${path}`, sha256: sha256Hex(bytes) }
  }
  const writeFile = (path: string, bytes: Buffer): Ref => {
    const file = join(v1, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    return { url: `/v1/${path}`, sha256: sha256Hex(bytes) }
  }

  const themeBytes = Buffer.from(JSON.stringify(theme))
  const themeFile = writeFile('providers/clara/themes/night/night.json', themeBytes)
  const version = write('providers/clara/themes/night/1.0.0.json', {
    schemaVersion: 1,
    section: 'themes',
    provider: 'clara',
    product: 'night',
    version: '1.0.0',
    themes: [
      {
        file: 'night.json',
        sha256: themeFile.sha256,
        id: 'night',
        name: 'Night',
      },
    ],
  })
  const packageManifest = write('providers/clara/themes/night/index.json', {
    schemaVersion: 1,
    section: 'themes',
    provider: 'clara',
    product: 'night',
    name: 'Night',
    latest: '1.0.0',
    versions: { '1.0.0': version },
  })
  const themeList = write('providers/clara/themes/index.json', {
    schemaVersion: 1,
    section: 'themes',
    provider: 'clara',
    packages: { night: packageManifest },
  })
  const provider = write('providers/clara/index.json', {
    schemaVersion: 1,
    provider: { id: 'clara', name: 'Clara' },
    sections: { themes: themeList },
  })
  const themes = write('themes/index.json', {
    schemaVersion: 1,
    section: 'themes',
    providers: { clara: provider },
  })
  const core = write('core/index.json', {
    schemaVersion: 1,
    section: 'core',
    packages: {},
  })
  write('index.json', {
    schemaVersion: 1,
    sections: { core, themes },
  })
}

async function serve(root: string): Promise<{ base: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0] ?? '/'
    try {
      response.setHeader('content-type', 'application/json')
      response.end(readFileSync(join(root, path)))
    } catch {
      response.statusCode = 404
      response.end('missing')
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    base,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function useConfig(base: string): void {
  process.env.CLARA_CONFIG_DIR = join(tempRoot(), 'config')
  process.env.CLARA_CACHE_DIR = join(tempRoot(), 'cache')
  delete process.env.CLARA_RELEASE_PUBLIC_KEY
  const config = readCliRegistryConfig()
  config.registries.official = {
    url: `${base}/v1`,
    priority: 100,
    trusted: true,
    enabled: true,
  }
  writeCliRegistryConfig(config)
}

const validTheme = {
  schemaVersion: 1,
  name: 'Night',
  light: {
    background: '#ffffff',
    foreground: '#111111',
    primary: '#3355ff',
    'primary-foreground': '#ffffff',
  },
  dark: {
    background: '#000000',
    foreground: '#f5f5f5',
    primary: '#88aaff',
    'primary-foreground': '#000000',
  },
}

afterEach(() => {
  if (originalConfigDir === undefined) delete process.env.CLARA_CONFIG_DIR
  else process.env.CLARA_CONFIG_DIR = originalConfigDir
  if (originalCacheDir === undefined) delete process.env.CLARA_CACHE_DIR
  else process.env.CLARA_CACHE_DIR = originalCacheDir
  if (originalPublicKey === undefined) delete process.env.CLARA_RELEASE_PUBLIC_KEY
  else process.env.CLARA_RELEASE_PUBLIC_KEY = originalPublicKey
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('theme install', () => {
  it('validates and saves a registry theme', async () => {
    const root = tempRoot()
    writeThemeRegistry(root, validTheme)
    const server = await serve(root)
    useConfig(server.base)
    try {
      const code = await runInstallCommand(['clara/themes/night'])
      expect(code).toBe(0)
      const saved = join(resolvePaths().configDir, 'themes', 'night.json')
      expect(JSON.parse(readFileSync(saved, 'utf8'))).toMatchObject({
        schemaVersion: 1,
        name: 'Night',
      })
    } finally {
      await server.close()
    }
  })

  it('rejects an invalid theme with schema errors', async () => {
    const root = tempRoot()
    writeThemeRegistry(root, {
      schemaVersion: 1,
      name: 'Broken',
      light: { background: '#ffffff' },
      dark: {},
    })
    const server = await serve(root)
    useConfig(server.base)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const code = await runInstallCommand(['clara/themes/night'])
      expect(code).toBe(1)
      expect(error.mock.calls.flat().join(' ')).toContain('is required')
      expect(() => readFileSync(join(resolvePaths().configDir, 'themes', 'night.json'))).toThrow()
    } finally {
      error.mockRestore()
      await server.close()
    }
  })
})
