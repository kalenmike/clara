// Supervises the one long-lived process this console owns: the local dev
// registry. A registry started anywhere else is detected and reported, never
// adopted or killed.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { cleanEnv, executableFor, killProcessTree, stripAnsi } from './process.mjs'

const MAX_LOG_LINES = 80
const PROBE_TIMEOUT_MS = 1_500
const KILL_GRACE_MS = 5_000

export class RegistryError extends Error {
  constructor(message, code = 'registry_error') {
    super(message)
    this.name = 'RegistryError'
    this.code = code
  }
}

function devRegistryConfigPath(env = process.env, home = homedir()) {
  const override = env.CLARA_CONFIG_DIR?.trim()
  return join(override ? resolve(override) : join(home, '.config', 'clara'), 'config.json')
}

export function parseDevRegistryConfig(text, path) {
  let config
  try {
    config = JSON.parse(text)
  } catch (error) {
    throw new RegistryError(
      `The registry config at ${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      'registry_config'
    )
  }
  const dev = config?.registries?.dev
  if (!dev || typeof dev !== 'object' || Array.isArray(dev)) {
    throw new RegistryError(
      `No registry source named "dev" is configured in ${path}.`,
      'registry_config'
    )
  }
  if (dev.enabled === false) {
    throw new RegistryError(`The registry source "dev" is disabled in ${path}.`, 'registry_config')
  }
  if (typeof dev.url !== 'string' || !dev.url.trim()) {
    throw new RegistryError(`The registry source "dev" in ${path} has no URL.`, 'registry_config')
  }

  let url
  try {
    url = new URL(dev.url.trim())
  } catch {
    throw new RegistryError(
      `The registry source "dev" URL in ${path} is invalid: ${dev.url}`,
      'registry_config'
    )
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new RegistryError(
      `The registry source "dev" URL in ${path} must be a plain HTTP or HTTPS URL.`,
      'registry_config'
    )
  }
  if (url.search || url.hash) {
    throw new RegistryError(
      `The registry source "dev" URL in ${path} must not contain a query or fragment.`,
      'registry_config'
    )
  }
  return { url: dev.url.trim().replace(/\/+$/, ''), path }
}

function loadDevRegistryConfig(env = process.env, home = homedir()) {
  const path = devRegistryConfigPath(env, home)
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new RegistryError(
        `No registry config exists at ${path}. Add a "dev" registry source first.`,
        'registry_config'
      )
    }
    throw new RegistryError(
      `Could not read the registry config at ${path}: ${error instanceof Error ? error.message : String(error)}`,
      'registry_config'
    )
  }
  return parseDevRegistryConfig(text, path)
}

export function registryIndexUrl(baseUrl) {
  const url = new URL(baseUrl)
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1'
  else if (url.hostname === '::' || url.hostname === '[::]') url.hostname = '[::1]'
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/index.json`
  return url.toString()
}

async function probeDevRegistry(baseUrl, { fetchImpl = fetch, timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  if (!baseUrl) return false
  const controller = new AbortController()
  let timer
  const timedOut = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('probe timed out'))
    }, timeoutMs)
    timer.unref?.()
  })
  try {
    const response = await Promise.race([
      fetchImpl(registryIndexUrl(baseUrl), {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      }),
      timedOut,
    ])
    return Boolean(response?.ok)
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

function readStoreState(root) {
  const storeDir = join(root, 'dist', 'dev-registry')
  const indexPath = join(storeDir, 'v1', 'index.json')
  if (!existsSync(indexPath)) {
    return { storeDir, storeExists: false, storeUpdatedAt: null }
  }
  let updatedAt = null
  try {
    updatedAt = statSync(indexPath).mtime.toISOString()
  } catch {
    updatedAt = null
  }
  return { storeDir, storeExists: true, storeUpdatedAt: updatedAt }
}

function timestamp(now) {
  return new Date(now()).toISOString()
}

export class DevRegistryService {
  constructor({
    root,
    env = process.env,
    home = homedir(),
    platform = process.platform,
    spawnImpl = spawn,
    fetchImpl = fetch,
    now = Date.now,
    onChange = () => {},
    probe = probeDevRegistry,
  }) {
    this.root = root
    this.env = env
    this.home = home
    this.platform = platform
    this.spawnImpl = spawnImpl
    this.fetchImpl = fetchImpl
    this.now = now
    this.onChange = onChange
    this.probe = probe
    this.process = null
    this.lastExit = null
    this.lastExitFailed = false
    this.logs = []
    this.partialLine = ''
  }

  readConfig() {
    try {
      return { config: loadDevRegistryConfig(this.env, this.home), error: null }
    } catch (error) {
      return {
        config: { url: null, path: devRegistryConfigPath(this.env, this.home) },
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async serving(url) {
    if (!url) return false
    return this.probe(url, { fetchImpl: this.fetchImpl })
  }

  appendLog(chunk) {
    const text = stripAnsi(chunk.toString()).replaceAll('\r', '')
    const parts = (this.partialLine + text).split('\n')
    this.partialLine = parts.pop() ?? ''
    for (const line of parts) {
      if (line.trim() !== '') this.logs.push(line)
    }
    while (this.logs.length > MAX_LOG_LINES) this.logs.shift()
  }

  flushPartial() {
    if (this.partialLine.trim() !== '') this.logs.push(this.partialLine)
    this.partialLine = ''
    while (this.logs.length > MAX_LOG_LINES) this.logs.shift()
  }

  async snapshot() {
    const { config, error } = this.readConfig()
    const url = config.url
    const isServing = await this.serving(url)
    const proc = this.process
    let state = 'stopped'
    if (proc?.stopping) state = 'stopping'
    else if (proc) state = isServing ? 'running' : 'starting'
    else if (isServing) state = 'external'
    else if (this.lastExitFailed) state = 'failed'

    return {
      url,
      configPath: config.path,
      ...(error ? { configError: error } : {}),
      ...readStoreState(this.root),
      serving: isServing,
      managed: Boolean(proc),
      state,
      pid: proc ? (proc.child.pid ?? null) : null,
      startedAt: proc?.startedAt ?? null,
      lastExit: this.lastExit,
      logs: [...this.logs, ...(this.partialLine.trim() ? [this.partialLine] : [])].slice(
        -MAX_LOG_LINES
      ),
    }
  }

  async start(spec, { build = false } = {}) {
    if (this.process) {
      throw new RegistryError(
        'The dev registry is already starting or running in this console.',
        'registry_running'
      )
    }
    const { config } = this.readConfig()
    if (await this.serving(config.url)) {
      throw new RegistryError(
        `A dev registry is already serving at ${config.url} outside this console. Use it, or stop that process first.`,
        'registry_external'
      )
    }

    const startedAt = timestamp(this.now)
    this.logs = []
    this.partialLine = ''
    this.lastExit = null
    this.lastExitFailed = false

    let child
    try {
      child = this.spawnImpl(executableFor(spec.command, this.platform), spec.args ?? [], {
        cwd: this.root,
        env: cleanEnv(this.env),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: this.platform !== 'win32',
        windowsHide: true,
      })
    } catch (error) {
      this.lastExit = { code: null, signal: null, at: timestamp(this.now) }
      this.lastExitFailed = true
      throw new RegistryError(
        `Could not start the dev registry: ${error instanceof Error ? error.message : String(error)}`,
        'spawn_failed'
      )
    }

    let resolveDone
    const done = new Promise((resolve) => {
      resolveDone = resolve
    })
    const proc = {
      child,
      build,
      startedAt,
      stopping: false,
      intentionalStop: false,
      finished: false,
      done,
      resolveDone,
      killTimer: undefined,
    }
    this.process = proc

    const finish = (code, signal, failure) => {
      if (proc.finished) return
      proc.finished = true
      clearTimeout(proc.killTimer)
      this.flushPartial()
      if (failure) this.logs.push(failure)
      while (this.logs.length > MAX_LOG_LINES) this.logs.shift()
      this.lastExit = {
        code: typeof code === 'number' ? code : null,
        signal: signal ?? null,
        at: timestamp(this.now),
      }
      this.lastExitFailed = !proc.intentionalStop && (code !== 0 || Boolean(failure))
      if (this.process === proc) this.process = null
      proc.resolveDone()
      this.onChange()
    }

    const collect = (data) => {
      if (proc.finished) return
      this.appendLog(data)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    child.on('error', (error) => {
      finish(null, null, `[process error] ${error.message}`)
    })
    child.on('close', (code, signal) => finish(code, signal))
    this.onChange()
    return this.snapshot()
  }

  async stop() {
    const proc = this.process
    if (!proc) {
      const { config } = this.readConfig()
      if (await this.serving(config.url)) {
        throw new RegistryError(
          `The dev registry at ${config.url} was not started by this console, so it will not be stopped here.`,
          'registry_external'
        )
      }
      return this.snapshot()
    }
    if (proc.stopping) return this.snapshot()

    proc.stopping = true
    proc.intentionalStop = true
    killProcessTree(proc.child, 'SIGTERM', { platform: this.platform })
    proc.killTimer = setTimeout(() => {
      if (!proc.finished) killProcessTree(proc.child, 'SIGKILL', { platform: this.platform })
    }, KILL_GRACE_MS)
    proc.killTimer.unref?.()
    this.onChange()

    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, KILL_GRACE_MS + 1_000)
      timer.unref?.()
    })
    await Promise.race([proc.done, timeout])
    clearTimeout(timer)
    if (!proc.finished) {
      killProcessTree(proc.child, 'SIGKILL', { platform: this.platform })
      await Promise.race([proc.done, timeout])
    }
    return this.snapshot()
  }

  async shutdown() {
    const proc = this.process
    if (!proc || proc.finished) return
    proc.intentionalStop = true
    proc.stopping = true
    killProcessTree(proc.child, 'SIGTERM', { platform: this.platform })
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, 2_000)
      timer.unref?.()
    })
    await Promise.race([proc.done, timeout])
    clearTimeout(timer)
    if (!proc.finished) killProcessTree(proc.child, 'SIGKILL', { platform: this.platform })
  }
}
