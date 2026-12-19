import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const SCHEMA = 1
const LOCK_SUFFIX = '.lock'
const PANEL_BACKEND_FILENAME = 'panel-backend.json'
const PANEL_REGISTRATION_FILENAME = 'panel.json'
const CLIENT_STATUS_FILENAME = 'client-status.json'

/** Header carrying the hub core's per-launch panel backend token. */
export const PANEL_BACKEND_TOKEN_HEADER = 'x-clara-panel-backend-token'
/** Header carrying the hub core's per-launch read-only client status token. */
export const CLIENT_STATUS_TOKEN_HEADER = 'x-clara-client-status-token'

/**
 * Resolve the discovery file. The hub, CLI, MCP, and desktop shells must all
 * agree on this path, so it is deliberately independent of the hub's config and
 * data directories. `CLARA_RUNTIME_FILE` wins for tests and custom installs.
 */
export function runtimeFile(env = process.env) {
  const configured = env.CLARA_RUNTIME_FILE?.trim()
  if (configured) return configured

  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Clara', 'runtime.json')
  }
  if (process.platform === 'win32') {
    const base =
      env.LOCALAPPDATA?.trim() || env.APPDATA?.trim() || join(homedir(), 'AppData', 'Local')
    return join(base, 'Clara', 'runtime.json')
  }

  const runtime = env.XDG_RUNTIME_DIR?.trim()
  if (runtime) return join(runtime, 'clara', 'runtime.json')
  const data = env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share')
  return join(data, 'clara', 'runtime.json')
}

export function readRuntimeState(file = runtimeFile()) {
  try {
    if (!existsSync(file)) return undefined
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return validate(value)
  } catch {
    return undefined
  }
}

export function writeRuntimeState(state, file = runtimeFile()) {
  const next = validate(state)
  if (!next) throw new Error('Invalid runtime state')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  try {
    renameSync(temp, file)
  } catch (cause) {
    rmSync(temp, { force: true })
    throw cause
  }
  return file
}

/** Keep the last ports as a hint, but make the state clearly not live. */
export function stopRuntimeState(file = runtimeFile(), pid) {
  const current = readRuntimeState(file)
  if (!current) return
  if (pid !== undefined && current.pid !== pid) return
  try {
    writeRuntimeState(
      {
        ...current,
        state: 'stopped',
        updatedAt: new Date().toISOString(),
      },
      file
    )
  } catch {
    // Shutdown must not fail because the runtime file is unwritable.
  }
}

/**
 * Mark the runtime stopped when the process that published it is gone. Windows
 * terminates a child without running its shutdown handler, so the supervisor
 * or stack stop has to clear the discovery file instead.
 */
export function clearDeadRuntimeState(file = runtimeFile()) {
  const current = readRuntimeState(file)
  if (!current || current.state !== 'running' || isProcessAlive(current.pid)) return
  stopRuntimeState(file, current.pid)
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (cause) {
    return cause?.code === 'EPERM'
  }
}

export function isRuntimeLive(state) {
  return Boolean(state && state.state === 'running' && isProcessAlive(state.pid))
}

/** The hub core <-> panel process private handoff lives under the data dir. */
export function panelBackendPath(dataDir) {
  return join(dataDir, PANEL_BACKEND_FILENAME)
}

/** The public panel process publishes its live endpoint here for the bridge. */
export function panelRegistrationPath(dataDir) {
  return join(dataDir, PANEL_REGISTRATION_FILENAME)
}

export function panelBackendFile(env = process.env) {
  const configured = env.CLARA_PANEL_BACKEND_FILE?.trim()
  if (configured) return configured
  return panelBackendPath(claraDataDir(env))
}

export function panelRegistrationFile(env = process.env) {
  const configured = env.CLARA_PANEL_REGISTRATION_FILE?.trim()
  if (configured) return configured
  return panelRegistrationPath(claraDataDir(env))
}

/**
 * Private handoff for the hub's loopback-only read-only client status bridge.
 * The token is scoped to that bridge and is never part of the public runtime
 * discovery file.
 */
export function clientStatusPath(dataDir) {
  return join(dataDir, CLIENT_STATUS_FILENAME)
}

export function clientStatusFile(env = process.env) {
  const configured = env.CLARA_CLIENT_STATUS_FILE?.trim()
  if (configured) return configured
  return clientStatusPath(claraDataDir(env))
}

export function readPanelBackendHandoff(file = panelBackendFile()) {
  return readJsonFile(file, validatePanelBackendHandoff)
}

export function writePanelBackendHandoff(handoff, file = panelBackendFile()) {
  const next = validatePanelBackendHandoff(handoff)
  if (!next) throw new Error('Invalid panel backend handoff')
  writePrivateJsonFile(file, next)
  return file
}

export function clearPanelBackendHandoff(pid, file = panelBackendFile()) {
  clearPidFile(file, pid)
}

export function isPanelBackendHandoffLive(handoff) {
  return Boolean(handoff && validatePanelBackendHandoff(handoff) && isProcessAlive(handoff.pid))
}

export function livePanelBackendHandoff(file = panelBackendFile()) {
  const handoff = readPanelBackendHandoff(file)
  if (isPanelBackendHandoffLive(handoff)) return handoff
  if (handoff) clearPanelBackendHandoff(handoff.pid, file)
  return undefined
}

export function readPanelRegistration(file = panelRegistrationFile()) {
  return readJsonFile(file, validatePanelRegistration)
}

export function writePanelRegistration(registration, file = panelRegistrationFile()) {
  const next = validatePanelRegistration(registration)
  if (!next) throw new Error('Invalid panel registration')
  writePrivateJsonFile(file, next)
  return file
}

export function clearPanelRegistration(pid, file = panelRegistrationFile()) {
  clearPidFile(file, pid)
}

export function isPanelRegistrationLive(registration) {
  return Boolean(
    registration && validatePanelRegistration(registration) && isProcessAlive(registration.pid)
  )
}

export function livePanelRegistration(file = panelRegistrationFile()) {
  const registration = readPanelRegistration(file)
  if (isPanelRegistrationLive(registration)) return registration
  if (registration) clearPanelRegistration(registration.pid, file)
  return undefined
}

export function readClientStatusHandoff(file = clientStatusFile()) {
  return readJsonFile(file, validateClientStatusHandoff)
}

export function writeClientStatusHandoff(handoff, file = clientStatusFile()) {
  const next = validateClientStatusHandoff(handoff)
  if (!next) throw new Error('Invalid client status handoff')
  writePrivateJsonFile(file, next)
  return file
}

export function clearClientStatusHandoff(pid, file = clientStatusFile()) {
  clearPidFile(file, pid)
}

export function isClientStatusHandoffLive(handoff) {
  return Boolean(
    handoff && validateClientStatusHandoff(handoff) && isProcessAlive(handoff.pid)
  )
}

export function liveClientStatusHandoff(file = clientStatusFile()) {
  const handoff = readClientStatusHandoff(file)
  if (isClientStatusHandoffLive(handoff)) return handoff
  if (handoff) clearClientStatusHandoff(handoff.pid, file)
  return undefined
}

/**
 * A single hub owns one runtime file. The lock directory is atomic on every
 * platform; a dead PID is treated as stale and removed.
 */
export function acquireRuntimeLock(file = runtimeFile()) {
  const path = `${file}${LOCK_SUFFIX}`
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(path, { mode: 0o700 })
      writeFileSync(join(path, 'pid'), `${process.pid}\n`, { mode: 0o600 })
      return {
        acquired: true,
        path,
        release: () => rmSync(path, { recursive: true, force: true }),
      }
    } catch (cause) {
      if (cause?.code !== 'EEXIST') throw cause
      const owner = readLockPid(path)
      if (owner && isProcessAlive(owner)) {
        return { acquired: false, path, pid: owner }
      }
      rmSync(path, { recursive: true, force: true })
    }
  }

  return { acquired: false, path }
}

function readLockPid(path) {
  try {
    const value = Number.parseInt(readFileSync(join(path, 'pid'), 'utf8').trim(), 10)
    return Number.isInteger(value) && value > 0 ? value : undefined
  } catch {
    return undefined
  }
}

function validate(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const state = value
  if (state.schema !== SCHEMA) return undefined
  if (state.state !== 'running' && state.state !== 'stopped') return undefined
  if (!Number.isInteger(state.pid) || state.pid <= 0) return undefined
  if (typeof state.startedAt !== 'string' || typeof state.updatedAt !== 'string') return undefined
  if (typeof state.version !== 'string') return undefined
  if (state.mode !== 'local' && state.mode !== 'container') return undefined
  if (typeof state.configDir !== 'string' || typeof state.dataDir !== 'string') return undefined

  const local = endpoint(state.local, true)
  if (state.local !== undefined && !local) return undefined
  const panel = endpoint(state.panel, false)
  if (state.panel !== undefined && !panel) return undefined

  return {
    schema: SCHEMA,
    state: state.state,
    pid: state.pid,
    startedAt: state.startedAt,
    updatedAt: state.updatedAt,
    version: state.version,
    mode: state.mode,
    configDir: state.configDir,
    dataDir: state.dataDir,
    ...(local ? { local } : {}),
    ...(panel ? { panel } : {}),
  }
}

function claraDataDir(env) {
  const configured = env.CLARA_DATA_DIR?.trim()
  if (configured) return configured
  const dataHome = env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share')
  return join(dataHome, 'clara')
}

function readJsonFile(file, validate) {
  try {
    if (!existsSync(file)) return undefined
    return validate(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    return undefined
  }
}

function writePrivateJsonFile(file, value) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  try {
    renameSync(temp, file)
  } catch (cause) {
    rmSync(temp, { force: true })
    throw cause
  }
}

function clearPidFile(file, pid) {
  if (pid !== undefined) {
    const current = readJsonFile(file, (value) => value)
    if (current && typeof current === 'object' && current.pid !== pid) return
  }
  try {
    rmSync(file, { force: true })
  } catch {
    // A missing or unwritable handoff file must not fail shutdown.
  }
}

function panelEndpoint(value) {
  if (!isRecord(value)) return undefined
  const host = typeof value.host === 'string' ? value.host.trim() : ''
  const port = Number(value.port)
  const url = typeof value.url === 'string' ? value.url.trim() : ''
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535 || !url) return undefined
  return { host, port, url }
}

function panelIdentity(value) {
  if (!isRecord(value) || value.schema !== SCHEMA) return undefined
  if (!Number.isInteger(value.pid) || value.pid <= 0) return undefined
  if (typeof value.startedAt !== 'string' || typeof value.version !== 'string') return undefined
  const endpoint = panelEndpoint(value)
  if (!endpoint) return undefined
  return {
    schema: SCHEMA,
    pid: value.pid,
    startedAt: value.startedAt,
    version: value.version,
    ...endpoint,
  }
}

function validatePanelBackendHandoff(value) {
  const identity = panelIdentity(value)
  if (!identity || !isRecord(value)) return undefined
  const token = typeof value.token === 'string' ? value.token.trim() : ''
  if (!token) return undefined
  return { ...identity, token }
}

function validatePanelRegistration(value) {
  return panelIdentity(value)
}

function validateClientStatusHandoff(value) {
  if (!isRecord(value) || value.schema !== SCHEMA) return undefined
  if (!Number.isInteger(value.pid) || value.pid <= 0) return undefined
  if (typeof value.startedAt !== 'string') return undefined
  const endpoint = panelEndpoint(value)
  if (!endpoint) return undefined
  const token = typeof value.token === 'string' ? value.token.trim() : ''
  if (!token) return undefined
  return {
    schema: SCHEMA,
    pid: value.pid,
    startedAt: value.startedAt,
    ...endpoint,
    token,
  }
}

function isRecord(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function endpoint(value, websocket) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const host = typeof value.host === 'string' ? value.host.trim() : ''
  const port = Number(value.port)
  const url = typeof value.url === 'string' ? value.url.trim() : ''
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535) return undefined
  if (!url) return undefined
  if (websocket) {
    const wsUrl = typeof value.wsUrl === 'string' ? value.wsUrl.trim() : ''
    if (!wsUrl) return undefined
    return { host, port, url, wsUrl }
  }
  return { host, port, url }
}
