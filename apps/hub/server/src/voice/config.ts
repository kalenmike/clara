import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { VoiceServiceError } from './errors.ts'

const BLAB_DEFAULT_PORT = 8880

export type VoiceEndpoint = {
  url: string
  token: string
  /** The Blab config file the token or address came from, when readable. */
  configPath?: string
}

export type ConfigReader = (path: string) => string | undefined

/**
 * Resolve Blab's endpoint and bearer token the way the desktop shell did:
 * `BLAB_URL` / `BLAB_TOKEN` override the config file, and the config file lives
 * under `BLAB_CONFIG_DIR` (or `CLARA_VOICE_CONFIG_DIR`), XDG, or `~/.config/blab`.
 * The hub-only port override used by the voice service is honored as well.
 */
export function resolveBlabEndpoint(
  env: NodeJS.ProcessEnv = process.env,
  read: ConfigReader = defaultRead
): VoiceEndpoint {
  const path = blabConfigPath(env)
  const rawFile = path ? read(path) : undefined
  const file = parseConfigFile(rawFile)
  const token = trimmed(env.BLAB_TOKEN) ?? trimmed(stringValue(file?.token))
  if (!token) {
    throw new VoiceServiceError(
      503,
      'voice_not_configured',
      'Blab is not set up on the hub machine. Start Blab once to create its configuration.'
    )
  }
  if (/[\r\n\0]/.test(token)) {
    throw new VoiceServiceError(
      503,
      'voice_not_configured',
      "Blab's saved token is not valid. Start Blab again to update its configuration."
    )
  }

  const configuredUrl = trimmed(env.BLAB_URL)
  const url = configuredUrl
    ? normalizeBlabUrl(configuredUrl)
    : deriveBlabUrl(
        trimmed(env.BLAB_HOST) ?? trimmed(stringValue(file?.host)) ?? '127.0.0.1',
        resolvePort(env, file)
      )
  return {
    url,
    token,
    ...(path ? { configPath: path } : {}),
  }
}

function blabConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const dir = trimmed(env.BLAB_CONFIG_DIR) ?? trimmed(env.CLARA_VOICE_CONFIG_DIR)
  if (dir) return join(dir, 'config.json')
  const xdg = trimmed(env.XDG_CONFIG_HOME)
  if (xdg) return join(xdg, 'blab', 'config.json')
  const home = trimmed(env.HOME) ?? homedir()
  return join(home, '.config', 'blab', 'config.json')
}

function normalizeBlabUrl(raw: string): string {
  const trimmedRaw = raw.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(trimmedRaw)
  } catch {
    throw badAddress()
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0 ||
    parsed.username.length > 0 ||
    parsed.password.length > 0 ||
    parsed.search.length > 0 ||
    parsed.hash.length > 0
  ) {
    throw badAddress()
  }
  const path = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.protocol}//${parsed.host}${path}`
}

export function blabCapabilitiesUrl(base: string): string {
  return `${base.replace(/\/+$/, '')}/v1/capabilities`
}

export function blabSpeechWsUrl(base: string): string {
  const url = new URL(`${base.replace(/\/+$/, '')}/v1/speech`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

function resolvePort(env: NodeJS.ProcessEnv, file: ParsedConfig | undefined): number {
  const claraPort = envPort(env.CLARA_VOICE_PORT, 'CLARA_VOICE_PORT')
  if (claraPort !== undefined) return claraPort
  const blabPort = envPort(env.BLAB_PORT, 'BLAB_PORT')
  if (blabPort !== undefined) return blabPort
  return portNumber(file?.port) ?? BLAB_DEFAULT_PORT
}

function envPort(value: string | undefined, name: string): number | undefined {
  const raw = trimmed(value)
  if (raw === undefined) return undefined
  const port = portNumber(raw)
  if (port === undefined) {
    throw new VoiceServiceError(
      503,
      'voice_not_configured',
      `${name} is not a valid port. Set a port between 1 and 65535.`
    )
  }
  return port
}

function deriveBlabUrl(host: string, port: number): string {
  const normalized = host.trim()
  const bindHost =
    normalized === '' || normalized === '0.0.0.0' || normalized === '::' || normalized === '[::]'
      ? '127.0.0.1'
      : normalized
  const formatted = bindHost.includes(':') && !bindHost.startsWith('[') ? `[${bindHost}]` : bindHost
  return normalizeBlabUrl(`http://${formatted}:${port}`)
}

type ParsedConfig = Record<string, unknown>

function parseConfigFile(text: string | undefined): ParsedConfig | undefined {
  if (!text) return undefined
  try {
    const value = JSON.parse(text) as unknown
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
    return value as ParsedConfig
  } catch {
    return undefined
  }
}

function portNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 65_535 ? value : undefined
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const port = Number.parseInt(value.trim(), 10)
    return port >= 1 && port <= 65_535 ? port : undefined
  }
  return undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function trimmed(value: string | undefined): string | undefined {
  const next = value?.trim()
  return next ? next : undefined
}

function badAddress(): VoiceServiceError {
  return new VoiceServiceError(
    503,
    'voice_not_configured',
    "Blab's address is not valid. Check its configuration."
  )
}

function defaultRead(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}
