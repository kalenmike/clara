import { execFile } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { AdapterProbe } from '@clara/adapter-runtime'

const exec = promisify(execFile)
const minimum = '0.180.0'

export type Harness = { codex: { binary: string } }

export function findBinary(setting?: string): string | undefined {
  const command = setting?.trim() || 'codex'
  const explicit = /[/\\]/.test(command)
  const dirs = [
    ...(process.env.PATH ?? '').split(delimiter).filter(Boolean),
    join(homedir(), '.local', 'bin'),
  ]
  const names =
    process.platform === 'win32' && !command.endsWith('.exe')
      ? [command, `${command}.exe`]
      : [command]
  const paths = explicit
    ? [resolve(command)]
    : dirs.flatMap((dir) => names.map((name) => resolve(dir, name)))
  return paths.find((path) => {
    try {
      accessSync(path, constants.X_OK)
      return statSync(path).isFile()
    } catch {
      return false
    }
  })
}

export async function probe(harness: Harness, timeout = 4000): Promise<AdapterProbe> {
  const start = Date.now()
  try {
    const { stdout } = await exec(harness.codex.binary, ['--version'], {
      timeout,
      windowsHide: true,
    })
    const match = /\bcodex-cli\s+(\d+)\.(\d+)\.(\d+)/.exec(stdout)
    if (!match) throw new Error('Unexpected Codex version response')
    const [, major, minor, patch] = match
    const version = `${major}.${minor}.${patch}`
    const latencyMs = Date.now() - start
    if (Number(major) === 0 && Number(minor) < 180) {
      return {
        ok: false,
        version,
        latencyMs,
        code: 'unsupported',
        status: 501,
        message: `Update Codex CLI to ${minimum} or later`,
      }
    }
    return { ok: true, version, latencyMs, code: 'ready', status: 200 }
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      code: 'codex_offline',
      status: 503,
      message: 'The configured Codex binary did not answer. Check --codex-path.',
    }
  }
}
