import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createClaraClient, type ClaraClient } from '@clara/api-client'
import { isRuntimeLive, readRuntimeState, runtimeFile } from '@clara/runtime-state'

export type HubClientResolution =
  | {
      status: 'ready'
      client: ClaraClient
      url: string
      token: string
      source: 'env' | 'runtime'
    }
  | { status: 'not-running' }
  | { status: 'unavailable'; message: string }

export type HubClientOptions = {
  env?: NodeJS.ProcessEnv
  fetch?: typeof globalThis.fetch
}

/**
 * Resolve the local hub API client for a CLI command.
 *
 * A live runtime endpoint or explicit `CLARA_API_URL` is authoritative: once
 * resolved, the caller must not fall back to local writes on API errors. Only
 * the absence of both means the hub is definitively down and a local fallback
 * is safe.
 */
export function resolveHubClient(options: HubClientOptions = {}): HubClientResolution {
  const env = options.env ?? process.env
  const configuredUrl = env.CLARA_API_URL?.trim()
  if (configuredUrl) {
    const url = configuredUrl.replace(/\/+$/, '')
    const token = readToken(env, undefined)
    if (!token) {
      return {
        status: 'unavailable',
        message:
          'CLARA_API_URL is set but no hub API token was found. Set CLARA_API_TOKEN or CLARA_API_TOKEN_FILE.',
      }
    }
    return {
      status: 'ready',
      client: makeClient(url, token, options.fetch),
      url,
      token,
      source: 'env',
    }
  }

  const runtime = readRuntimeState(runtimeFile(env))
  if (!runtime || !isRuntimeLive(runtime) || !runtime.local) return { status: 'not-running' }

  const token = readToken(env, runtime.configDir)
  if (!token) {
    return {
      status: 'unavailable',
      message: `The hub is running but no API token was found in ${runtime.configDir}.`,
    }
  }
  return {
    status: 'ready',
    client: makeClient(runtime.local.url.replace(/\/+$/, ''), token, options.fetch),
    url: runtime.local.url.replace(/\/+$/, ''),
    token,
    source: 'runtime',
  }
}

function makeClient(url: string, token: string, fetchImpl?: typeof globalThis.fetch): ClaraClient {
  return createClaraClient({
    baseUrl: url,
    headers: { authorization: `Bearer ${token}` },
    fetch:
      fetchImpl ??
      ((input, init) =>
        globalThis.fetch(input, {
          ...init,
          signal: init?.signal ?? AbortSignal.timeout(10_000),
        })),
  })
}

function readToken(env: NodeJS.ProcessEnv, runtimeConfigDir: string | undefined): string {
  const configured = env.CLARA_API_TOKEN?.trim()
  if (configured) return configured

  const explicitFile = env.CLARA_API_TOKEN_FILE?.trim()
  if (explicitFile) return readTokenFile(explicitFile)

  const configHome = env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config')
  const configDir = runtimeConfigDir || env.CLARA_CONFIG_DIR?.trim() || join(configHome, 'clara')
  return readTokenFile(join(configDir, 'api.token'))
}

function readTokenFile(path: string): string {
  if (!existsSync(path)) return ''
  return readFileSync(path, 'utf8').trim()
}
