import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { releasePublicKey } from '../src/release-key.ts'

const here = dirname(fileURLToPath(import.meta.url))
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('release public key', () => {
  it('reads an explicit env override and ignores blank values', () => {
    expect(releasePublicKey({ CLARA_RELEASE_PUBLIC_KEY: ' test-key ' })).toBe('test-key')
    expect(releasePublicKey({ CLARA_RELEASE_PUBLIC_KEY: '   ' })).toBeUndefined()
    expect(releasePublicKey({})).toBeUndefined()
  })

  it('reads the build-defined key when no env is passed', () => {
    const bun = process.env.BUN_BIN?.trim() || 'bun'
    const probe = spawnSync(bun, ['--version'], { encoding: 'utf8' })
    if (probe.error || probe.status !== 0) return

    const dir = mkdtempSync(join(tmpdir(), 'clara-release-key-'))
    dirs.push(dir)
    const entry = join(dir, 'entry.ts')
    const outfile = join(dir, 'entry.mjs')
    writeFileSync(
      entry,
      `import { releasePublicKey } from ${JSON.stringify(resolve(here, '../src/release-key.ts'))}\n` +
        "process.stdout.write(releasePublicKey() ?? 'missing')\n"
    )
    const built = spawnSync(
      bun,
      [
        'build',
        entry,
        '--target=node',
        '--outfile',
        outfile,
        '--define',
        'process.env.CLARA_RELEASE_PUBLIC_KEY="baked-release-key"',
      ],
      { encoding: 'utf8' }
    )
    expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0)

    const run = spawnSync(process.execPath, [outfile], { encoding: 'utf8' })
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0)
    expect(run.stdout).toBe('baked-release-key')
  })
})
