import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Hono } from 'hono'
import {
  DEFAULT_REGISTRY_URL,
  REGISTRY_SOURCE_ID_PATTERN,
  RegistrySet,
  allowsInsecureHttpHost,
  isProviderSection,
  normalizeRegistryBaseUrl,
  releasePublicKey,
  resolveDownloadUrl,
  selectTargetArtifact,
  type ProviderRegistrySection,
  type RegistryCandidate,
  type RegistrySource,
} from '@clara/registry'
import { isAdapterUpdateAvailable } from '@clara/shared-types'
import { createLogger } from '@clara/logging'
import {
  adapterBinaryName,
  archiveFormat,
  detectAdapterTarget,
  downloadVerified,
  extractArchive,
  isAdapterVersion,
  readAdapterProvenance,
  type AdapterInstallProvenance,
  type AdapterTarget,
} from '@clara/adapter-artifact'
import { jsonBody } from './http.ts'
import { claraPaths } from './paths.ts'
import { adapterInstallRoot } from './provenance.ts'
import { pruneAdapterInstallVersions } from './versions.ts'
import {
  adapterProcessAlive,
  adapterServiceKind,
  removeAdapterService,
  restoreAdapterService,
  selfCommand,
  selfEntry,
  snapshotAdapterService,
  stopAdapter,
} from './service.ts'
import { readState } from './state.ts'
import type { AdapterPaths } from './types.ts'

const logger = createLogger('adapter')

const RESTART_DELAY_MS = 750
const STOP_TIMEOUT_MS = 10_000
const AUTH_TIMEOUT_MS = 90_000
const ROLLBACK_TIMEOUT_MS = 60_000
const BUSY_WINDOW_MS = 10 * 60_000

export type AdapterUpdateState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'staged'
  | 'restarting'
  | 'succeeded'
  | 'failed'
  | 'rolled-back'

export type AdapterUpdateStatus = {
  schemaVersion: 1
  state: AdapterUpdateState
  from?: string
  to?: string
  startedAt: string
  updatedAt: string
  error?: string
  rolledBack?: boolean
}

type AdapterUpdatePlan = {
  schemaVersion: 1
  kind: string
  label: string
  from: string
  to: string
  platform: string
  oldRoot: string
  newRoot: string
  registryUrl: string
  registryId: string
  provider: string
  section: string
  installArgs: string[]
  pid: number
  startedAt: string
}

type AdapterRelease = {
  candidate: RegistryCandidate
  source: RegistrySource
  provider: string
  section: string
}

export type AdapterUpdateSourceOverride = {
  registryId: string
  registryUrl: string
  provider?: string
  section?: string
}

export type AdapterUpdateTarget = {
  kind: string
  label: string
  version: string
  paths: AdapterPaths
  containerized: boolean
  /** The install directory; defaults to the running adapter's directory. */
  root?: string
  platform?: AdapterTarget
  fetchImpl?: typeof fetch
  /** Start the restart supervisor; injected by tests that only stage. */
  supervise?: (paths: AdapterPaths, planPath: string, kind: string) => void
}

export class AdapterUpdateError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AdapterUpdateError'
    this.status = status
    this.code = code
  }
}

export function adapterUpdateStatusPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'update.json')
}

export function readAdapterUpdateStatus(paths: AdapterPaths): AdapterUpdateStatus {
  const path = adapterUpdateStatusPath(paths)
  if (!existsSync(path)) return idleUpdateStatus()
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<AdapterUpdateStatus>
    if (value.schemaVersion !== 1 || typeof value.state !== 'string') {
      return idleUpdateStatus()
    }
    return {
      schemaVersion: 1,
      state: value.state as AdapterUpdateState,
      ...(typeof value.from === 'string' ? { from: value.from } : {}),
      ...(typeof value.to === 'string' ? { to: value.to } : {}),
      startedAt: typeof value.startedAt === 'string' ? value.startedAt : new Date().toISOString(),
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date().toISOString(),
      ...(typeof value.error === 'string' ? { error: value.error } : {}),
      ...(value.rolledBack === true ? { rolledBack: true } : {}),
    }
  } catch {
    return idleUpdateStatus()
  }
}

function idleUpdateStatus(): AdapterUpdateStatus {
  const now = new Date().toISOString()
  return { schemaVersion: 1, state: 'idle', startedAt: now, updatedAt: now }
}

/** Register the adapter's own maintenance surface. */
export function registerAdapterUpdateRoutes(app: Hono, options: AdapterUpdateTarget): void {
  app.get('/harness/v1/maintenance/update', (c) => c.json(readAdapterUpdateStatus(options.paths)))
  app.post('/harness/v1/maintenance/update', async (c) => {
    const body = await jsonBody<unknown>(c)
    try {
      const request = parseUpdateRequest(body)
      const result = await stageAdapterUpdate(options, request.version, request.source)
      return c.json({ accepted: true, ...result }, 202)
    } catch (cause) {
      if (cause instanceof AdapterUpdateError) {
        return c.json({ error: { code: cause.code, message: cause.message } }, cause.status as 400)
      }
      return c.json(
        {
          error: {
            code: 'update_failed',
            message: cause instanceof Error ? cause.message : String(cause),
          },
        },
        500
      )
    }
  })
}

function parseUpdateRequest(body: unknown): {
  version?: string
  source?: AdapterUpdateSourceOverride
} {
  if (!isRecord(body)) {
    throw new AdapterUpdateError(400, 'invalid_request', 'The update request must be an object')
  }
  if (body.version !== undefined && typeof body.version !== 'string') {
    throw new AdapterUpdateError(400, 'invalid_request', 'The update version must be a string')
  }
  return {
    ...(typeof body.version === 'string' ? { version: body.version } : {}),
    ...(body.source === undefined ? {} : { source: parseUpdateSource(body.source) }),
  }
}

type ParsedUpdateSource = {
  registryId: string
  registryUrl: string
  provider?: string
  section?: ProviderRegistrySection
}

function parseUpdateSource(value: unknown): ParsedUpdateSource {
  if (!isRecord(value)) {
    throw new AdapterUpdateError(400, 'invalid_request', 'The update source must be an object')
  }
  if (typeof value.registryId !== 'string') {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      'The update source registryId must be a string'
    )
  }
  const registryId = value.registryId.trim()
  if (!REGISTRY_SOURCE_ID_PATTERN.test(registryId)) {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      'The update source registryId must be 1-32 lowercase letters, numbers, or dashes'
    )
  }
  if (typeof value.registryUrl !== 'string') {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      'The update source registryUrl must be a string'
    )
  }
  let registryUrl: string
  try {
    registryUrl = normalizeRegistrySourceUrl(value.registryUrl, 'update source registry URL')
  } catch (cause) {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      cause instanceof Error ? cause.message : String(cause)
    )
  }
  const provider = parseOptionalSourcePart(value.provider, 'provider')
  if (provider !== undefined && !REGISTRY_SOURCE_ID_PATTERN.test(provider)) {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      'The update source provider must be 1-32 lowercase letters, numbers, or dashes'
    )
  }
  const section = parseOptionalSourcePart(value.section, 'section')
  if (section !== undefined && !isProviderSection(section)) {
    throw new AdapterUpdateError(400, 'invalid_request', 'The update source section is invalid')
  }
  return {
    registryId,
    registryUrl,
    ...(provider !== undefined ? { provider } : {}),
    ...(section !== undefined ? { section } : {}),
  }
}

function parseOptionalSourcePart(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      `The update source ${name} must be a string`
    )
  }
  const part = value.trim()
  if (!part) {
    throw new AdapterUpdateError(
      400,
      'invalid_request',
      `The update source ${name} must not be empty`
    )
  }
  return part
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export type AdapterUpdateCheck = {
  current: string
  latest: string
  available: boolean
  platform: string
  registryUrl: string
  registryId: string
  provider: string
  section: string
}

/**
 * Compare the running adapter with its recorded registry without staging
 * anything. A local or provenance-less install cannot be checked remotely.
 */
export async function checkAdapterUpdate(target: AdapterUpdateTarget): Promise<AdapterUpdateCheck> {
  const root = target.root ?? adapterInstallRoot()
  if (!root) {
    throw new AdapterUpdateError(
      409,
      'update_unavailable',
      'This adapter has no install directory to update.'
    )
  }
  const provenance = readAdapterProvenance(root)
  if (!provenance || provenance.source !== 'registry' || !provenance.registryUrl) {
    throw new AdapterUpdateError(
      409,
      'update_unavailable',
      'This adapter has no recorded registry. Reinstall it with the current command to enable remote updates.'
    )
  }
  const platform = target.platform ?? detectAdapterTarget()
  const release = await resolveAdapterRelease(provenance, target, platform)
  return {
    current: target.version,
    latest: release.candidate.version,
    available: isAdapterUpdateAvailable({
      current: target.version,
      latest: release.candidate.version,
      currentAt: provenance.installedAt,
      latestAt: release.candidate.manifest.publishedAt,
    }),
    platform,
    registryUrl: release.source.url,
    registryId: release.source.id,
    provider: release.provider,
    section: release.section,
  }
}

/**
 * Load the adapter from its recorded registry source. The source is isolated
 * from every other registry, so a custom or unsigned source never needs the
 * official signature key.
 */
async function resolveAdapterRelease(
  provenance: AdapterInstallProvenance,
  target: AdapterUpdateTarget,
  platform: AdapterTarget,
  requestedVersion?: string,
  sourceOverride?: AdapterUpdateSourceOverride
): Promise<AdapterRelease> {
  const override = sourceOverride ? parseUpdateSource(sourceOverride) : undefined
  const source = override
    ? registrySourceFor(override.registryId, override.registryUrl)
    : recordedRegistrySource(provenance)
  const provider = override?.provider ?? (provenance.provider?.trim() || 'clara')
  const recordedSection = provenance.section?.trim()
  const section: ProviderRegistrySection =
    override?.section ?? (isProviderSection(recordedSection) ? recordedSection : 'adapters')
  const set = new RegistrySet({
    sources: [source],
    target: platform,
    ...(target.fetchImpl ? { fetchImpl: target.fetchImpl } : {}),
  })

  const [health] = await set.status()
  if (!health || health.status === 'unreachable' || health.status === 'invalid') {
    const detail = health?.errors.join('; ')
    const label = override ? 'update' : 'recorded'
    throw new AdapterUpdateError(
      409,
      health?.status === 'invalid' ? 'registry_invalid' : 'registry_unavailable',
      `The adapter's ${label} registry ${source.url} is unavailable` +
        `${detail ? `: ${detail}` : ''}. Reinstall it with the current command or add the source again.`
    )
  }

  const resolution = await set.resolve(
    { provider, section, product: target.kind },
    {
      target: platform,
      ...(requestedVersion ? { version: requestedVersion } : {}),
    }
  )
  const candidate = resolution.candidate
  if (!candidate) {
    throw new AdapterUpdateError(
      409,
      requestedVersion ? 'version_mismatch' : 'registry_not_found',
      requestedVersion
        ? `The adapter's registry does not publish ${target.kind} ${requestedVersion}.`
        : `The adapter's registry does not publish ${target.kind} for ${platform}.`
    )
  }
  return { candidate, source, provider, section }
}

/**
 * Older installers derived the registry base from the installer URL with one
 * segment too few stripped and recorded the product directory instead, e.g.
 * `<base>/providers/clara/adapters/claude`. Recover the base before normalizing
 * so the recorded v1 product path never becomes `<product>/v1`.
 */
function recordedRegistryUrl(value: string): string {
  try {
    const url = new URL(value.trim())
    const segments = url.pathname.split('/')
    const providers = segments.indexOf('providers')
    if (providers > 0) {
      url.pathname = segments.slice(0, providers).join('/') || '/'
      url.search = ''
      url.hash = ''
      return url.toString().replace(/\/+$/, '')
    }
  } catch {
    // Let normalizeRegistryBaseUrl report the invalid URL.
  }
  return value
}

function normalizeRegistrySourceUrl(value: string, label: string): string {
  return normalizeRegistryBaseUrl(recordedRegistryUrl(value), label)
}

/** Trust the recorded source, verifying the official signature when baked in. */
function recordedRegistrySource(provenance: AdapterInstallProvenance): RegistrySource {
  const url = normalizeRegistrySourceUrl(
    provenance.registryUrl ?? '',
    'recorded adapter registry URL'
  )
  const configured = provenance.registryId?.trim()
  const id =
    configured && REGISTRY_SOURCE_ID_PATTERN.test(configured)
      ? configured
      : url === DEFAULT_REGISTRY_URL
        ? 'official'
        : 'recorded'
  return registrySourceFor(id, url)
}

/** One isolated update source; only the baked official id verifies signatures. */
function registrySourceFor(id: string, url: string): RegistrySource {
  const publicKey = id === 'official' ? releasePublicKey() : undefined
  return {
    id,
    url,
    priority: 100,
    trusted: true,
    enabled: true,
    ...(publicKey ? { publicKey } : {}),
  }
}

/**
 * Check the pinned registry, stage the newer build, and hand the restart to a
 * detached supervisor. The old adapter keeps running until every byte has been
 * verified and extracted.
 */
export async function stageAdapterUpdate(
  target: AdapterUpdateTarget,
  requestedVersion?: string,
  sourceOverride?: AdapterUpdateSourceOverride
): Promise<{ from: string; to: string }> {
  const root = target.root ?? adapterInstallRoot()
  if (!root) {
    throw new AdapterUpdateError(
      409,
      'update_unavailable',
      'This adapter has no install directory to update.'
    )
  }
  const provenance = readAdapterProvenance(root)
  if (
    !provenance ||
    provenance.source !== 'registry' ||
    (!provenance.registryUrl && !sourceOverride)
  ) {
    throw new AdapterUpdateError(
      409,
      'update_unavailable',
      'This adapter has no recorded registry. Reinstall it with the current command to enable remote updates.'
    )
  }
  const currentStatus = readAdapterUpdateStatus(target.paths)
  if (
    ['checking', 'downloading', 'staged', 'restarting'].includes(currentStatus.state) &&
    Date.now() - Date.parse(currentStatus.updatedAt) < BUSY_WINDOW_MS
  ) {
    throw new AdapterUpdateError(409, 'update_busy', 'An adapter update is already in progress.')
  }

  const startedAt = new Date().toISOString()
  writeAdapterUpdateStatus(target.paths, {
    schemaVersion: 1,
    state: 'checking',
    from: target.version,
    startedAt,
  })

  let staging: string | undefined
  let archive: string | undefined
  try {
    const platform = target.platform ?? detectAdapterTarget()
    const release = await resolveAdapterRelease(
      provenance,
      target,
      platform,
      requestedVersion,
      sourceOverride
    )
    const latest = release.candidate.version
    if (requestedVersion && requestedVersion !== latest) {
      throw new AdapterUpdateError(
        409,
        'version_mismatch',
        `The adapter's registry publishes ${latest}, not ${requestedVersion}.`
      )
    }
    if (
      !isAdapterUpdateAvailable({
        current: target.version,
        latest,
        currentAt: provenance.installedAt,
        latestAt: release.candidate.manifest.publishedAt,
      })
    ) {
      throw new AdapterUpdateError(
        409,
        'already_current',
        `The adapter already runs ${target.version}.`
      )
    }
    const artifact = selectTargetArtifact(release.candidate.artifacts, platform)
    if (!artifact) {
      throw new AdapterUpdateError(
        409,
        'update_unsupported',
        `No ${latest} build is published for ${platform}.`
      )
    }
    const artifactUrl = resolveDownloadUrl(
      artifact.url,
      release.candidate.manifestUrl,
      'adapter artifact URL'
    )
    if (!allowedArtifactUrl(artifactUrl)) {
      throw new AdapterUpdateError(
        409,
        'update_unavailable',
        'The adapter registry returned an insecure artifact URL.'
      )
    }

    const base = dirname(root)
    const newRoot = join(base, latest)
    if (newRoot === root || !isAdapterVersion(latest)) {
      throw new AdapterUpdateError(409, 'update_invalid', 'The published version is invalid.')
    }

    writeAdapterUpdateStatus(target.paths, {
      schemaVersion: 1,
      state: 'downloading',
      from: target.version,
      to: latest,
      startedAt,
    })
    staging = mkdtempSync(join(base, '.update-'))
    archive = join(tmpdir(), `clara-adapter-update-${process.pid}-${Date.now()}`)
    await downloadVerified({
      url: artifactUrl,
      destination: archive,
      sha256: artifact.sha256,
      size: artifact.size,
      ...(target.fetchImpl ? { fetchImpl: target.fetchImpl } : {}),
    })
    extractArchive({ archive, dest: staging, format: archiveFormat(artifactUrl) })
    const binary = join(staging, adapterBinaryName(target.kind, platform))
    if (!existsSync(binary)) {
      throw new AdapterUpdateError(
        409,
        'update_invalid',
        `The adapter archive did not contain ${adapterBinaryName(target.kind, platform)}.`
      )
    }
    if (process.platform !== 'win32') chmodSync(binary, 0o755)

    rmSync(newRoot, { recursive: true, force: true })
    renameSync(staging, newRoot)
    staging = undefined

    const plan: AdapterUpdatePlan = {
      schemaVersion: 1,
      kind: target.kind,
      label: target.label,
      from: target.version,
      to: latest,
      platform,
      oldRoot: root,
      newRoot,
      registryUrl: release.source.url,
      registryId: release.source.id,
      provider: release.provider,
      section: release.section,
      installArgs: provenance.installArgs ?? [],
      pid: process.pid,
      startedAt,
    }
    const planPath = adapterUpdatePlanPath(target.paths)
    writeJson(planPath, plan)
    writeAdapterUpdateStatus(target.paths, {
      schemaVersion: 1,
      state: 'staged',
      from: target.version,
      to: latest,
      startedAt,
    })

    if (target.supervise) target.supervise(target.paths, planPath, target.kind)
    else startUpdateSupervisor(target.paths, planPath, target.kind)
    writeAdapterUpdateStatus(target.paths, {
      schemaVersion: 1,
      state: 'restarting',
      from: target.version,
      to: latest,
      startedAt,
    })
    return { from: target.version, to: latest }
  } catch (cause) {
    writeAdapterUpdateStatus(target.paths, {
      schemaVersion: 1,
      state: 'failed',
      from: target.version,
      startedAt,
      error: cause instanceof Error ? cause.message : String(cause),
    })
    throw cause
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true })
    if (archive) rmSync(archive, { force: true })
  }
}

/** The detached supervisor: stop, reinstall, verify, or roll back. */
export async function applyAdapterUpdate(
  definition: { kind: string; label: string; paths: AdapterPaths },
  args: string[]
): Promise<void> {
  const planPath = argValue(args, '--plan')
  if (!planPath) throw new Error('apply-update needs --plan <path>')
  const plan = readPlan(planPath)
  await sleep(RESTART_DELAY_MS)

  const statusBase = {
    schemaVersion: 1 as const,
    from: plan.from,
    to: plan.to,
    startedAt: plan.startedAt,
  }
  const write = (state: AdapterUpdateState, error?: string) =>
    writeAdapterUpdateStatus(definition.paths, {
      ...statusBase,
      state,
      ...(error ? { error } : {}),
    })

  logger.info(`Clara adapter update ${plan.from} -> ${plan.to}`)
  write('restarting')
  const snapshot = snapshotAdapterService(plan.kind)
  try {
    for (const action of stopAdapter(plan.kind, definition.paths)) logger.info(action)
    await waitForExit(plan.pid, STOP_TIMEOUT_MS)
    if (adapterProcessAlive(plan.pid)) {
      try {
        process.kill(plan.pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
    }

    const binary = join(plan.newRoot, adapterBinaryName(plan.kind, plan.platform))
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CLARA_ADAPTER_VERSION: plan.to,
      CLARA_ADAPTER_REGISTRY_URL: plan.registryUrl,
      CLARA_ADAPTER_REGISTRY_ID: plan.registryId,
      CLARA_ADAPTER_PROVIDER: plan.provider,
      CLARA_ADAPTER_SECTION: plan.section,
      CLARA_ADAPTER_SOURCE: 'registry',
    }
    const installed = run(binary, ['install', '--reuse-pairing', ...plan.installArgs], env)
    if (installed.status !== 0) {
      await rollback(definition, plan, snapshot, write, 'The new adapter install failed.')
      return
    }
    const started = run(binary, ['start'], env)
    if (started.status !== 0) {
      await rollback(definition, plan, snapshot, write, 'The new adapter did not start.')
      return
    }
    if (!(await waitForAuthentication(definition.paths, plan.pid, AUTH_TIMEOUT_MS))) {
      await rollback(definition, plan, snapshot, write, 'The new adapter did not authenticate.')
      return
    }
    write('succeeded')
    rmSync(planPath, { force: true })
    pruneAdapterInstallVersions(dirname(plan.newRoot), plan.to, claraPaths(process.env).configDir)
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    write('failed', message)
    logger.error(message)
  }
}

async function rollback(
  definition: { kind: string; label: string; paths: AdapterPaths },
  plan: AdapterUpdatePlan,
  snapshot: ReturnType<typeof snapshotAdapterService>,
  write: (state: AdapterUpdateState, error?: string) => void,
  reason: string
): Promise<void> {
  logger.error(reason)
  for (const action of stopAdapter(definition.kind, definition.paths)) logger.info(action)
  if (snapshot.kind === 'none') {
    for (const action of removeAdapterService({
      name: definition.kind,
      label: definition.label,
      entry: selfEntry(),
      paths: definition.paths,
    })) {
      logger.info(action)
    }
  } else {
    for (const action of restoreAdapterService(definition.kind, snapshot)) logger.info(action)
  }
  const oldBinary = join(plan.oldRoot, adapterBinaryName(plan.kind, plan.platform))
  run(oldBinary, ['start'], process.env)
  const restored = await waitForAuthentication(definition.paths, plan.pid, ROLLBACK_TIMEOUT_MS)
  write(
    restored ? 'rolled-back' : 'failed',
    restored ? reason : `${reason} Rollback did not authenticate.`
  )
}

function startUpdateSupervisor(paths: AdapterPaths, planPath: string, kind: string): void {
  mkdirSync(paths.dataDir, { recursive: true, mode: 0o700 })
  const logPath = join(paths.dataDir, 'update.log')
  const log = openSync(logPath, 'a', 0o600)
  const args = selfCommand(selfEntry(), 'apply-update', ['--plan', planPath])
  try {
    // A systemd user service kills its whole cgroup on stop. Run the supervisor
    // as a transient unit so it survives the old adapter's shutdown.
    if (process.platform === 'linux' && adapterServiceKind(kind) === 'systemd') {
      const envArgs = [
        ...(process.env.CLARA_ADAPTER_CONFIG_DIR
          ? [`--setenv=CLARA_ADAPTER_CONFIG_DIR=${process.env.CLARA_ADAPTER_CONFIG_DIR}`]
          : []),
        ...(process.env.CLARA_ADAPTER_DATA_DIR
          ? [`--setenv=CLARA_ADAPTER_DATA_DIR=${process.env.CLARA_ADAPTER_DATA_DIR}`]
          : []),
      ]
      const result = spawnSync(
        'systemd-run',
        [
          '--user',
          '--collect',
          '--quiet',
          `--property=StandardOutput=append:${logPath}`,
          `--property=StandardError=append:${logPath}`,
          ...envArgs,
          '--',
          process.execPath,
          ...args,
        ],
        { stdio: 'ignore', env: process.env, windowsHide: true, timeout: 10_000 }
      )
      if (result.status === 0) return
      logger.error('systemd-run could not start the update supervisor; falling back')
    }
    const child = spawn(process.execPath, args, {
      detached: true,
      stdio: ['ignore', log, log],
      env: process.env,
      windowsHide: true,
    })
    child.unref()
  } finally {
    closeSync(log)
  }
}

function allowedArtifactUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    return allowsInsecureHttpHost(url.hostname)
  } catch {
    return false
  }
}

function adapterUpdatePlanPath(paths: AdapterPaths): string {
  return join(paths.dataDir, 'update-plan.json')
}

function writeAdapterUpdateStatus(
  paths: AdapterPaths,
  status: Omit<AdapterUpdateStatus, 'updatedAt'>
): void {
  writeJson(adapterUpdateStatusPath(paths), {
    ...status,
    updatedAt: new Date().toISOString(),
  })
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${process.pid}.tmp`
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(temp, path)
}

function readPlan(path: string): AdapterUpdatePlan {
  const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<AdapterUpdatePlan>
  if (
    value.schemaVersion !== 1 ||
    typeof value.kind !== 'string' ||
    typeof value.from !== 'string' ||
    typeof value.to !== 'string' ||
    typeof value.platform !== 'string' ||
    typeof value.oldRoot !== 'string' ||
    typeof value.newRoot !== 'string' ||
    typeof value.registryUrl !== 'string' ||
    typeof value.pid !== 'number'
  ) {
    throw new Error('The adapter update plan is invalid.')
  }
  return {
    schemaVersion: 1,
    kind: value.kind,
    label: typeof value.label === 'string' ? value.label : value.kind,
    from: value.from,
    to: value.to,
    platform: value.platform,
    oldRoot: value.oldRoot,
    newRoot: value.newRoot,
    registryUrl: value.registryUrl,
    registryId:
      typeof value.registryId === 'string' && REGISTRY_SOURCE_ID_PATTERN.test(value.registryId)
        ? value.registryId
        : 'recorded',
    provider:
      typeof value.provider === 'string' && value.provider.trim() ? value.provider.trim() : 'clara',
    section:
      typeof value.section === 'string' && value.section.trim() ? value.section.trim() : 'adapters',
    installArgs: Array.isArray(value.installArgs)
      ? value.installArgs.filter((arg): arg is string => typeof arg === 'string')
      : [],
    pid: value.pid,
    startedAt: typeof value.startedAt === 'string' ? value.startedAt : new Date().toISOString(),
  }
}

function run(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): ReturnType<typeof spawnSync> {
  logger.info(`$ ${command} ${args.join(' ')}`)
  return spawnSync(command, [...args], { stdio: 'inherit', env, windowsHide: true })
}

async function waitForAuthentication(
  paths: AdapterPaths,
  oldPid: number,
  timeoutMs: number
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = readState(paths.statePath)
    if (
      state &&
      state.pid !== oldPid &&
      adapterProcessAlive(state.pid) &&
      state.hub.authenticated
    ) {
      return true
    }
    await sleep(500)
  }
  return false
}

async function waitForExit(pid: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!adapterProcessAlive(pid)) return
    await sleep(100)
  }
}

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
