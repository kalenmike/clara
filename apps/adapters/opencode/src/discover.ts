import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { OpenCodeConfig } from './config.ts'
import { OpenCodeGateway } from './opencode.ts'

export type { OpenCodeConfig } from './config.ts'

export type DiscoveryInput = {
  url?: string
  username?: string
  password?: string
  opencodePath?: string
}

type ServiceFile = { url?: string; password?: string }

export async function discoverOpenCode(input: DiscoveryInput): Promise<OpenCodeConfig | undefined> {
  const candidates: OpenCodeConfig[] = []
  if (input.url) {
    candidates.push({
      url: input.url.replace(/\/+$/, ''),
      username: input.username || 'opencode',
      ...(input.password ? { password: input.password } : {}),
    })
  }

  const service = readServiceFile()
  if (service?.url) {
    candidates.push({
      url: service.url.replace(/\/+$/, ''),
      username: 'opencode',
      ...(service.password ? { password: service.password } : {}),
    })
  }

  const envUrl = process.env.OPENCODE_URL?.trim()
  if (envUrl) {
    const password = input.password ?? process.env.OPENCODE_PASSWORD
    candidates.push({
      url: envUrl.replace(/\/+$/, ''),
      username: input.username || process.env.OPENCODE_USERNAME || 'opencode',
      ...(password ? { password } : {}),
    })
  }

  for (const candidate of [
    { url: 'http://127.0.0.1:4096', username: 'opencode' },
    { url: 'http://localhost:4096', username: 'opencode' },
  ]) {
    candidates.push({ ...candidate, ...(input.password ? { password: input.password } : {}) })
  }

  const binary = findOpenCodeBinary(input.opencodePath)
  for (const candidate of candidates) {
    const gateway = new OpenCodeGateway({
      url: candidate.url!,
      username: candidate.username || 'opencode',
      ...(candidate.password ? { password: candidate.password } : {}),
    })
    const probe = await gateway.probe(1_500)
    if (probe.ok) {
      return { ...candidate, ...(binary ? { opencodePath: binary } : {}) }
    }
  }

  // An explicit URL stays the primary server even when it is unreachable now;
  // the adapter logs the failure and falls back to the local binary.
  if (input.url) {
    return {
      url: input.url.replace(/\/+$/, ''),
      username: input.username || 'opencode',
      ...(input.password ? { password: input.password } : {}),
      ...(binary ? { opencodePath: binary } : {}),
    }
  }

  // No reachable server: the adapter can launch the installed OpenCode itself.
  if (binary) return { opencodePath: binary }
  return undefined
}

/** Locate the OpenCode CLI without assuming a package manager or PATH entry. */
export function findOpenCodeBinary(
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env
): string | undefined {
  const configured = explicit?.trim() || env.OPENCODE_BIN?.trim()
  if (configured) return executable(configured) ? configured : undefined

  const candidates: string[] = []
  for (const directory of (env.PATH ?? '').split(delimiter)) {
    if (directory) candidates.push(join(directory, 'opencode'))
  }
  const home = env.HOME?.trim() || homedir()
  candidates.push(
    join(home, '.opencode', 'bin', 'opencode'),
    join(home, '.local', 'bin', 'opencode'),
    join(home, 'bin', 'opencode')
  )
  for (const candidate of candidates) {
    if (executable(candidate)) return candidate
  }
  return undefined
}

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function readOpenCodeVersion(binary: string, timeoutMs = 4_000): string | undefined {
  const result = spawnSync(binary, ['--version'], {
    timeout: timeoutMs,
    encoding: 'utf8',
  })
  if (result.status !== 0) return undefined
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
  const match = text.match(/\d+\.\d+\.\d+(?:[-+][\w.-]+)?/)
  return match?.[0]
}

function readServiceFile(): ServiceFile | undefined {
  const stateHome = process.env.XDG_STATE_HOME?.trim() || join(homedir(), '.local', 'state')
  const path = join(stateHome, 'opencode', 'service.json')
  try {
    if (!existsSync(path)) return undefined
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as ServiceFile
    return typeof parsed.url === 'string' ? parsed : undefined
  } catch {
    return undefined
  }
}
