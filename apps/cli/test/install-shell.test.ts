import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const templatePath = fileURLToPath(new URL('../scripts/install.sh', import.meta.url))
const platform = process.platform === 'linux' && process.arch === 'x64' ? 'linux-x64' : undefined
const roots: string[] = []

function tempDir(): string {
  const root = mkdtempSync(join(tmpdir(), 'clara-shell-install-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function runInstaller(root: string): Promise<void> {
  const version = '0.1.5'
  const unpack = join(root, 'unpack')
  mkdirSync(unpack, { recursive: true })
  const binary = join(unpack, 'clara')
  writeFileSync(
    binary,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then printf '${version} (test, build test)\\n'; exit 0; fi\nexit 0\n`,
    { mode: 0o755 }
  )
  chmodSync(binary, 0o755)
  const archivePath = join(root, 'clara.tar.gz')
  const tar = spawnSync('tar', ['-czf', archivePath, '-C', unpack, 'clara'], { encoding: 'utf8' })
  expect(tar.status, tar.stderr).toBe(0)
  const archive = readFileSync(archivePath)
  const sha256 = createHash('sha256').update(archive).digest('hex')

  let projection = ''
  const server = createServer((request, response) => {
    if (request.url === '/core/install.json') {
      response.setHeader('content-type', 'application/json')
      response.end(projection)
      return
    }
    if (request.url === '/core/install.json.sig') {
      response.end('AA==')
      return
    }
    if (request.url === '/artifact.tar.gz') {
      response.end(archive)
      return
    }
    response.statusCode = 404
    response.end('not found')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { port } = server.address() as AddressInfo
    const baseUrl = `http://127.0.0.1:${port}`
    projection = JSON.stringify(
      {
        schemaVersion: 1,
        version,
        artifacts: {
          [platform!]: {
            url: `${baseUrl}/artifact.tar.gz`,
            sha256,
            size: archive.length,
          },
        },
      },
      null,
      2
    )

    const script = join(root, 'install.sh')
    const template = readFileSync(templatePath, 'utf8')
    writeFileSync(
      script,
      template
        .replaceAll('__CLARA_REGISTRY_URL__', baseUrl)
        .replaceAll('__CLARA_RELEASE_PUBLIC_KEY__', ''),
      { mode: 0o755 }
    )
    const env = {
      ...process.env,
      CLARA_DATA_DIR: join(root, 'data'),
      CLARA_CONFIG_DIR: join(root, 'config'),
      CLARA_BIN_DIR: join(root, 'bin'),
      CLARA_NO_DESKTOP: '1',
    }
    const result = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn('sh', [script, '--no-desktop'], { env })
        let stdout = ''
        let stderr = ''
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
          stdout += chunk
        })
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
          stderr += chunk
        })
        child.on('error', reject)
        child.on('close', (status) => resolve({ status, stdout, stderr }))
      }
    )
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

type InstallInfo = {
  schemaVersion: number
  version: string
  channel: string
  installedAt: string
  source: string
  previous?: string
}

describe.skipIf(!platform)('shell installer', () => {
  it('records the installed version for updates', async () => {
    const root = tempDir()
    await runInstaller(root)

    const info = JSON.parse(
      readFileSync(join(root, 'config', 'install.json'), 'utf8')
    ) as InstallInfo
    expect(info).toMatchObject({
      schemaVersion: 1,
      version: '0.1.5',
      channel: 'stable',
    })
    expect(info.source).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/artifact\.tar\.gz$/)
    expect(Number.isNaN(Date.parse(info.installedAt))).toBe(false)
    expect(info.previous).toBeUndefined()
  })

  it('keeps the previous version when replacing an install', async () => {
    const root = tempDir()
    mkdirSync(join(root, 'config'), { recursive: true })
    writeFileSync(
      join(root, 'config', 'install.json'),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          version: '0.1.4',
          channel: 'stable',
          installedAt: '2026-01-01T00:00:00Z',
          source: 'https://registry.test/v1/artifact.tar.gz',
        },
        null,
        2
      )}\n`
    )
    mkdirSync(join(root, 'data', 'versions', '0.1.4'), { recursive: true })
    writeFileSync(join(root, 'data', 'versions', '0.1.4', 'clara'), '#!/bin/sh\n', {
      mode: 0o755,
    })

    await runInstaller(root)

    const info = JSON.parse(
      readFileSync(join(root, 'config', 'install.json'), 'utf8')
    ) as InstallInfo
    expect(info.version).toBe('0.1.5')
    expect(info.previous).toBe('0.1.4')
  })
})
