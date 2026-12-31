// Loopback HTTP and SSE surface for the Clara Dev console. Every request is
// host-checked, mutations require a per-launch token, and no endpoint accepts
// an arbitrary command.

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ActionInputError,
  buildCommand,
  buildPreviewCommand,
  getAction,
  normalizeParams,
  publicActions,
} from './catalog.mjs'
import { JobRunner, JobRunnerError } from './jobs.mjs'
import { PreviewError, PreviewStore, publicPreview } from './previews.mjs'
import { commandDisplay, runCaptured } from './process.mjs'
import { DevRegistryService, RegistryError } from './registry.mjs'
import { ReleaseCache, collectState } from './state.mjs'
import { StorageCache } from './storage.mjs'
import { TerminalOpenError, openTerminal } from './terminal.mjs'

const DEFAULT_PORT = 5180
const DEFAULT_REFRESH_MS = 4_000
const RELEASE_REFRESH_MS = 5 * 60_000
const STORAGE_REFRESH_MS = 60_000
const PREVIEW_TIMEOUT_MS = 60_000
const MAX_BODY_BYTES = 64 * 1024
const SSE_HEARTBEAT_MS = 15_000
const PUBLIC_DIR = fileURLToPath(new URL('../public', import.meta.url))

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

class HttpError extends Error {
  constructor(status, code, message, output) {
    super(message)
    this.status = status
    this.code = code
    this.output = output
  }
}

function tokenMatches(candidate, expected) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false
  const left = Buffer.from(candidate)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

function normalizedHostname(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader) return null
  try {
    return new URL(`http://${hostHeader}`).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}

function isLoopbackHost(hostHeader) {
  const hostname = normalizedHostname(hostHeader)
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1'
}

function sameOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host.toLowerCase() === String(request.headers.host).toLowerCase()
  } catch {
    return false
  }
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  }
}

function sendJson(response, status, body) {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
  })
  response.end(text)
}

function sendError(response, status, code, message, output) {
  sendJson(response, status, {
    error: { code, message, ...(output !== undefined ? { output } : {}) },
  })
}

function readJsonBody(request) {
  return new Promise((resolveBody, reject) => {
    let settled = false
    let size = 0
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    request.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new HttpError(413, 'body_too_large', 'Request body is too large.'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) {
        resolveBody({})
        return
      }
      try {
        resolveBody(JSON.parse(text))
      } catch {
        reject(new HttpError(400, 'invalid_json', 'Request body is not valid JSON.'))
      }
    })
    request.on('error', (error) => fail(error))
  })
}

async function serveStatic(response, pathname, method, publicDir) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    sendError(response, 400, 'bad_path', 'Invalid path.')
    return
  }
  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const filePath = resolve(publicDir, relativePath)
  if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${sep}`)) {
    sendError(response, 403, 'forbidden', 'Forbidden path.')
    return
  }
  let info
  try {
    info = await stat(filePath)
  } catch {
    sendError(response, 404, 'not_found', 'Not found.')
    return
  }
  if (!info.isFile()) {
    sendError(response, 404, 'not_found', 'Not found.')
    return
  }
  const body = await readFile(filePath)
  const type = MIME_TYPES[extname(filePath)] ?? 'application/octet-stream'
  response.writeHead(200, {
    ...securityHeaders(),
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
  })
  response.end(method === 'HEAD' ? undefined : body)
}

function errorResponse(response, error, logger) {
  if (error instanceof HttpError) {
    sendError(response, error.status, error.code, error.message, error.output)
    return
  }
  if (error instanceof PreviewError) {
    sendError(response, 409, error.code, error.message)
    return
  }
  if (error instanceof ActionInputError) {
    sendError(response, 400, 'invalid_params', error.message)
    return
  }
  if (error instanceof JobRunnerError) {
    const status = error.code === 'not_found' ? 404 : error.code === 'spawn_failed' ? 500 : 409
    sendError(response, status, error.code, error.message)
    return
  }
  if (error instanceof RegistryError) {
    const status =
      error.code === 'spawn_failed' ? 500 : error.code === 'registry_config' ? 400 : 409
    sendError(response, status, error.code, error.message)
    return
  }
  logger.error?.('[dev-console] request failed:', error)
  sendError(response, 500, 'internal_error', 'The dev console could not complete that request.')
}

export function createDevConsoleServer({
  root = process.cwd(),
  env = process.env,
  home,
  platform = process.platform,
  port = DEFAULT_PORT,
  host = '127.0.0.1',
  token = randomBytes(24).toString('hex'),
  publicDir = PUBLIC_DIR,
  spawnImpl,
  fetchImpl,
  now = Date.now,
  refreshMs = DEFAULT_REFRESH_MS,
  stateIntervalMs = refreshMs,
  releaseIntervalMs = RELEASE_REFRESH_MS,
  storageIntervalMs = STORAGE_REFRESH_MS,
  collectStateImpl = collectState,
  runner,
  registry,
  releaseCache,
  storageCache,
  previews,
  openTerminalImpl = openTerminal,
  logger = console,
}) {
  if (host !== '127.0.0.1') {
    throw new Error('The dev console only binds to 127.0.0.1.')
  }
  const resolvedRoot = resolve(root)
  const startedAt = new Date(now()).toISOString()

  const jobRunner =
    runner ??
    new JobRunner({
      root: resolvedRoot,
      env,
      platform,
      spawnImpl,
      now,
    })
  const registryService =
    registry ??
    new DevRegistryService({
      root: resolvedRoot,
      env,
      home,
      platform,
      spawnImpl,
      fetchImpl,
      now,
    })
  const releases =
    releaseCache ??
    new ReleaseCache({
      root: resolvedRoot,
      env,
      platform,
      spawnImpl,
      now,
    })
  const storage =
    storageCache ??
    new StorageCache({
      root: resolvedRoot,
      env,
      home,
      platform,
      spawnImpl,
      now,
    })
  const previewStore = previews ?? new PreviewStore({ now })

  const clients = new Set()
  const previewControllers = new Set()
  const lifecycle = new Map()
  let actualPort = port
  let closed = false
  let currentSnapshot = null
  let refreshing = null
  let refreshAgain = false
  let refreshSoonTimer
  let stateTimer
  let releaseTimer
  let storageTimer
  let heartbeatTimer
  let serviceMutation = false
  const pendingFollowUps = new Map()
  const followUpTasks = new Set()

  function resolveFollowUp(action) {
    if (!action.followUp) return null
    const followUpAction = getAction(action.followUp, platform)
    if (!followUpAction) {
      throw new Error(`The follow-up action ${action.followUp} is not available.`)
    }
    const params = normalizeParams(followUpAction, {})
    return {
      action: followUpAction,
      spec: buildCommand(followUpAction, params),
    }
  }

  const broadcast = (event, data) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const response of clients) {
      try {
        response.write(payload)
      } catch {
        clients.delete(response)
      }
    }
  }

  const activity = () => ({
    active: jobRunner.active ?? null,
    recent: jobRunner.recent?.() ?? jobRunner.list?.() ?? [],
  })

  async function buildSnapshot() {
    const registrySnapshot = registryService.snapshot()
    return collectStateImpl({
      root: resolvedRoot,
      env,
      home,
      platform,
      spawnImpl,
      now,
      registrySnapshot,
      releaseSnapshot: releases.snapshot(),
      storageSnapshot: storage.snapshot(),
      activity: activity(),
    })
  }

  async function refreshState({ broadcast: shouldBroadcast = true } = {}) {
    if (refreshing) {
      refreshAgain = true
      return refreshing
    }
    refreshing = (async () => {
      let announce = shouldBroadcast
      do {
        refreshAgain = false
        const snapshot = await buildSnapshot()
        if (closed) break
        currentSnapshot = snapshot
        if (announce) broadcast('snapshot', snapshot)
        announce = true
      } while (refreshAgain && !closed)
      return currentSnapshot
    })()
    try {
      return await refreshing
    } finally {
      refreshing = null
    }
  }

  function refreshStateSoon() {
    if (closed || refreshSoonTimer) return
    refreshSoonTimer = setTimeout(() => {
      refreshSoonTimer = undefined
      refreshState().catch((error) => logger.error?.('[dev-console] state refresh failed:', error))
    }, 50)
    refreshSoonTimer.unref?.()
  }

  function startFollowUp(followUp) {
    const task = (async () => {
      try {
        await runServiceAction(followUp.action, followUp.spec)
      } catch (error) {
        logger.error?.('[dev-console] follow-up action failed:', error)
        broadcast('notice', {
          source: 'action',
          title: `Could not ${followUp.action.label.toLowerCase()}`,
          message: error instanceof Error ? error.message : String(error),
        })
      } finally {
        refreshStateSoon()
      }
    })().finally(() => {
      followUpTasks.delete(task)
    })
    followUpTasks.add(task)
  }

  function onJobChange(job) {
    broadcast('job', job)
    const followUp = pendingFollowUps.get(job.id)
    if (followUp && job.status !== 'running') {
      pendingFollowUps.delete(job.id)
      if (job.status === 'succeeded' && !closed) startFollowUp(followUp)
    }
    const marker = `${job.status}:${job.endedAt ?? ''}`
    if (lifecycle.get(job.id) !== marker) {
      lifecycle.set(job.id, marker)
      refreshStateSoon()
    }
  }

  jobRunner.onChange = onJobChange
  registryService.onChange = () => refreshStateSoon()
  const existingReleaseChange = releases.onChange
  releases.onChange = () => {
    existingReleaseChange?.()
    refreshStateSoon()
  }
  const existingStorageChange = storage.onChange
  storage.onChange = () => {
    existingStorageChange?.()
    refreshStateSoon()
  }

  async function previewAction(action, params) {
    if (jobRunner.hasActive?.() || serviceMutation || pendingFollowUps.size > 0) {
      throw new HttpError(409, 'busy', 'Wait for the current action to finish before previewing.')
    }
    const spec = buildCommand(action, params)
    const command = commandDisplay(spec)
    const followUp = resolveFollowUp(action)
    const followUpCommand = followUp ? commandDisplay(followUp.spec) : undefined
    const warning =
      action.effect === 'production'
        ? 'This action publishes to or changes the production environment.'
        : action.effect === 'install'
          ? 'This action replaces tools installed on this machine.'
          : undefined

    let output
    let exitCode
    if (action.previewMode === 'dry-run') {
      const previewSpec = buildPreviewCommand(action, params)
      const controller = new AbortController()
      previewControllers.add(controller)
      let result
      try {
        result = await runCaptured({
          ...previewSpec,
          cwd: resolvedRoot,
          env,
          platform,
          spawnImpl,
          timeoutMs: PREVIEW_TIMEOUT_MS,
          maxBytes: 512 * 1024,
          signal: controller.signal,
        })
      } finally {
        previewControllers.delete(controller)
      }
      if (result.aborted) {
        throw new HttpError(503, 'shutting_down', 'The dev console is shutting down.')
      }
      if (!result.ok) {
        const message = result.timedOut
          ? 'The dry-run preview timed out.'
          : `The dry-run preview exited with code ${result.code ?? 'unknown'}.`
        throw new HttpError(422, 'preview_failed', message, result.output)
      }
      output = result.output
      exitCode = result.code
    }

    const entry = previewStore.create({
      actionID: action.id,
      params,
      command,
      followUpCommand,
      effects: action.effects,
      warning,
      output,
      exitCode,
    })
    return publicPreview(entry)
  }

  async function runServiceAction(action, spec) {
    serviceMutation = true
    try {
      if (action.id === 'registry.stop') return await registryService.stop()
      return await registryService.start(spec, { build: action.id === 'registry.startBuild' })
    } finally {
      serviceMutation = false
    }
  }

  async function runAction(action, params, previewID) {
    if (jobRunner.hasActive?.() || pendingFollowUps.size > 0) {
      throw new HttpError(409, 'busy', 'Another action is still running. Wait for it to finish.')
    }
    if (serviceMutation) {
      throw new HttpError(409, 'busy', 'The dev registry is changing state. Try again in a moment.')
    }
    if (action.confirmation !== 'none') {
      previewStore.require(previewID, action.id, params)
    }

    const spec = buildCommand(action, params)
    const followUp = resolveFollowUp(action)
    if (action.runMode === 'service') {
      const registryState = await runServiceAction(action, spec)
      if (action.confirmation !== 'none') previewStore.consume(previewID)
      refreshStateSoon()
      return { kind: 'service', serviceID: action.serviceID, registry: registryState }
    }

    const job = jobRunner.start(spec, {
      actionID: action.id,
      label: action.label,
      effect: action.effect,
      cancellable: action.cancellable,
    })
    if (followUp) pendingFollowUps.set(job.id, followUp)
    if (action.confirmation !== 'none') previewStore.consume(previewID)
    return { kind: 'job', job }
  }

  function authenticate(request, url) {
    const header = request.headers['x-clara-dev-token']
    const candidate = url.pathname === '/api/events' ? url.searchParams.get('token') : header
    return tokenMatches(Array.isArray(candidate) ? candidate[0] : candidate, token)
  }

  async function routeApi(request, response, url) {
    const method = request.method ?? 'GET'
    const path = url.pathname

    if (method === 'GET' && path === '/api/bootstrap') {
      sendJson(response, 200, {
        schemaVersion: 1,
        token,
        refreshMs,
        checkout: { root: resolvedRoot, name: basename(resolvedRoot) },
        server: { port: actualPort, startedAt },
      })
      return
    }

    if (!authenticate(request, url)) {
      throw new HttpError(401, 'unauthorized', 'Missing or invalid dev console token.')
    }

    if (method === 'GET' && path === '/api/catalog') {
      sendJson(response, 200, { actions: publicActions(platform) })
      return
    }

    if (method === 'GET' && path === '/api/state') {
      const snapshot = await refreshState({ broadcast: false })
      sendJson(response, 200, snapshot)
      return
    }

    if (method === 'POST' && path === '/api/terminal/open') {
      try {
        const result = await openTerminalImpl({
          root: resolvedRoot,
          env,
          platform,
          spawnImpl,
        })
        sendJson(response, 200, { opened: true, ...result })
      } catch (error) {
        if (error instanceof TerminalOpenError) {
          throw new HttpError(503, 'terminal_unavailable', error.message)
        }
        throw error
      }
      return
    }

    if (method === 'POST' && path === '/api/releases/refresh') {
      Promise.resolve(releases.refresh()).catch((error) =>
        logger.error?.('[dev-console] release refresh failed:', error)
      )
      sendJson(response, 202, { state: 'loading' })
      return
    }

    if (method === 'POST' && path === '/api/storage/refresh') {
      Promise.resolve(storage.refresh()).catch((error) =>
        logger.error?.('[dev-console] storage refresh failed:', error)
      )
      sendJson(response, 202, { state: 'loading' })
      return
    }

    if (method === 'GET' && path === '/api/events') {
      response.writeHead(200, {
        ...securityHeaders(),
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      const snapshot = currentSnapshot ?? (await refreshState({ broadcast: false }))
      response.write(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`)
      const activeSummary = jobRunner.active
      const active = activeSummary ? (jobRunner.get?.(activeSummary.id) ?? activeSummary) : null
      if (active) response.write(`event: job\ndata: ${JSON.stringify(active)}\n\n`)
      clients.add(response)
      request.on('close', () => clients.delete(response))
      return
    }

    const previewMatch = path.match(/^\/api\/actions\/([^/]+)\/preview$/)
    if (method === 'POST' && previewMatch) {
      const action = getAction(decodeURIComponent(previewMatch[1]), platform)
      if (!action) throw new HttpError(404, 'unknown_action', 'That action is not available.')
      const body = await readJsonBody(request)
      const params = normalizeParams(action, body.params)
      sendJson(response, 200, await previewAction(action, params))
      return
    }

    const runMatch = path.match(/^\/api\/actions\/([^/]+)\/run$/)
    if (method === 'POST' && runMatch) {
      const action = getAction(decodeURIComponent(runMatch[1]), platform)
      if (!action) throw new HttpError(404, 'unknown_action', 'That action is not available.')
      const body = await readJsonBody(request)
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new HttpError(400, 'invalid_body', 'Request body must be a JSON object.')
      }
      if (body.previewID !== undefined && typeof body.previewID !== 'string') {
        throw new HttpError(400, 'invalid_body', 'previewID must be a string.')
      }
      const params = normalizeParams(action, body.params)
      sendJson(
        response,
        action.runMode === 'job' ? 202 : 200,
        await runAction(action, params, body.previewID)
      )
      return
    }

    const jobMatch = path.match(/^\/api\/jobs\/([^/]+)$/)
    if (method === 'GET' && jobMatch) {
      const job = jobRunner.get(decodeURIComponent(jobMatch[1]))
      if (!job) throw new HttpError(404, 'not_found', 'That job no longer exists.')
      sendJson(response, 200, job)
      return
    }

    const cancelMatch = path.match(/^\/api\/jobs\/([^/]+)\/cancel$/)
    if (method === 'POST' && cancelMatch) {
      const job = jobRunner.cancel(decodeURIComponent(cancelMatch[1]))
      sendJson(response, 200, { job })
      return
    }

    throw new HttpError(404, 'not_found', 'Unknown API route.')
  }

  const server = createServer(async (request, response) => {
    try {
      if (!isLoopbackHost(request.headers.host)) {
        throw new HttpError(403, 'forbidden_host', 'The dev console only accepts loopback hosts.')
      }
      const method = request.method ?? 'GET'
      if (method !== 'GET' && method !== 'HEAD' && !sameOrigin(request)) {
        throw new HttpError(403, 'forbidden_origin', 'Cross-origin requests are not allowed.')
      }
      const url = new URL(request.url ?? '/', `http://${request.headers.host}`)
      if (url.pathname.startsWith('/api/')) {
        await routeApi(request, response, url)
        return
      }
      if (method !== 'GET' && method !== 'HEAD') {
        throw new HttpError(405, 'method_not_allowed', 'Method not allowed.')
      }
      await serveStatic(response, url.pathname, method, publicDir)
    } catch (error) {
      if (response.headersSent) {
        response.end()
        return
      }
      errorResponse(response, error, logger)
    }
  })

  function startBackground() {
    if (stateIntervalMs > 0) {
      stateTimer = setInterval(() => {
        refreshState().catch((error) =>
          logger.error?.('[dev-console] state refresh failed:', error)
        )
      }, stateIntervalMs)
      stateTimer.unref?.()
    }
    if (releaseIntervalMs > 0) {
      releaseTimer = setInterval(() => {
        Promise.resolve(releases.refresh()).catch((error) =>
          logger.error?.('[dev-console] release refresh failed:', error)
        )
      }, releaseIntervalMs)
      releaseTimer.unref?.()
    }
    if (storageIntervalMs > 0) {
      storageTimer = setInterval(() => {
        Promise.resolve(storage.refresh()).catch((error) =>
          logger.error?.('[dev-console] storage refresh failed:', error)
        )
      }, storageIntervalMs)
      storageTimer.unref?.()
    }
    heartbeatTimer = setInterval(() => {
      for (const client of clients) {
        try {
          client.write(': heartbeat\n\n')
        } catch {
          clients.delete(client)
        }
      }
    }, SSE_HEARTBEAT_MS)
    heartbeatTimer.unref?.()
    refreshState().catch((error) => logger.error?.('[dev-console] initial state failed:', error))
    Promise.resolve(releases.refresh()).catch((error) =>
      logger.error?.('[dev-console] initial release status failed:', error)
    )
    Promise.resolve(storage.refresh()).catch((error) =>
      logger.error?.('[dev-console] initial storage sizes failed:', error)
    )
  }

  async function listen(listenPort = port) {
    await new Promise((resolveListen, reject) => {
      const onError = (error) => reject(error)
      server.once('error', onError)
      server.listen(listenPort, host, () => {
        server.off('error', onError)
        resolveListen()
      })
    })
    const address = server.address()
    if (address && typeof address === 'object') actualPort = address.port
    startBackground()
    return { port: actualPort, url: `http://${host}:${actualPort}` }
  }

  async function close() {
    closed = true
    clearInterval(stateTimer)
    clearInterval(releaseTimer)
    clearInterval(storageTimer)
    clearInterval(heartbeatTimer)
    clearTimeout(refreshSoonTimer)
    for (const controller of previewControllers) controller.abort()
    previewControllers.clear()
    releases.shutdown?.()
    storage.shutdown?.()
    for (const client of clients) client.end()
    clients.clear()
    await new Promise((resolveClose) => {
      if (!server.listening) {
        resolveClose()
        return
      }
      server.close(resolveClose)
      server.closeAllConnections?.()
    })
    await jobRunner.shutdown?.()
    if (followUpTasks.size > 0) await Promise.allSettled([...followUpTasks])
    await registryService.shutdown?.()
  }

  return {
    server,
    token,
    listen,
    close,
    refreshState,
    getSnapshot: () => currentSnapshot,
    get url() {
      return `http://${host}:${actualPort}`
    },
  }
}
