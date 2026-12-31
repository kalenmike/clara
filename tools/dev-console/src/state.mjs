// Read-only state collection. Each source is isolated so one missing tool or
// failed network request degrades only its own card. Published release status
// is cached separately because it contacts GitHub and the official registry.

import { readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { runCaptured } from './process.mjs'

const LOCAL_VERSION_SOURCES = [
  { id: 'cli', label: 'CLI', path: 'apps/cli/package.json' },
  { id: 'desktop', label: 'Desktop', path: 'apps/desktop/package.json' },
  { id: 'tui', label: 'TUI', path: 'apps/tui/package.json' },
  { id: 'opencode', label: 'OpenCode adapter', path: 'apps/adapters/opencode/package.json' },
  { id: 'claude', label: 'Claude Code adapter', path: 'apps/adapters/claude/package.json' },
  { id: 'pi', label: 'Pi adapter', path: 'apps/adapters/pi/package.json' },
  {
    id: 'antigravity',
    label: 'Antigravity adapter',
    path: 'apps/adapters/antigravity/package.json',
  },
  { id: 'codex', label: 'Codex adapter', path: 'apps/adapters/codex/package.json' },
]

export function extractJson(output) {
  const text = String(output ?? '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

function firstLine(text, fallback = '') {
  return (
    String(text ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? fallback
  )
}

function failureMessage(result, fallback) {
  if (result.error) return result.error
  const text = String(result.output ?? '').trim()
  return text ? text.split(/\r?\n/).slice(-3).join(' ') : fallback
}

function parseDirtyFiles(output) {
  return String(output ?? '')
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, 40)
    .map((line) => ({
      status: line.slice(0, 2).trim() || '?',
      path: line.slice(3).trim() || line.trim(),
    }))
}

async function collectCheckout(root, run) {
  const [branch, commit, subject, status, upstreamName, upstreamCount] = await Promise.all([
    run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], 4_000),
    run('git', ['rev-parse', '--short', 'HEAD'], 4_000),
    run('git', ['log', '-1', '--format=%s'], 4_000),
    run('git', ['status', '--porcelain=v1'], 4_000),
    run('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], 4_000),
    run('git', ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], 4_000),
  ])

  const errors = []
  if (!branch.ok) errors.push(`Git checkout unavailable: ${failureMessage(branch, 'git failed')}`)
  if (!status.ok) errors.push(`Git status unavailable: ${failureMessage(status, 'git failed')}`)
  const files = status.ok ? parseDirtyFiles(status.output) : []

  let upstream = null
  if (upstreamName.ok && upstreamCount.ok) {
    const [behind, ahead] = String(upstreamCount.output)
      .trim()
      .split(/\s+/)
      .map((value) => Number.parseInt(value, 10))
    upstream = {
      name: upstreamName.output.trim(),
      ahead: Number.isFinite(ahead) ? ahead : 0,
      behind: Number.isFinite(behind) ? behind : 0,
    }
  }

  return {
    name: basename(root),
    root,
    branch: branch.ok ? branch.output.trim() : 'unavailable',
    commit: commit.ok ? commit.output.trim() : 'unknown',
    subject: subject.ok ? firstLine(subject.output) : '',
    dirty: files.length > 0,
    files,
    upstream,
    ...(errors.length > 0 ? { error: errors.join(' ') } : {}),
  }
}

function parseInstalledTool(result, fallbackLabel) {
  const parsed = result.ok ? extractJson(result.output) : null
  if (!parsed || typeof parsed !== 'object') {
    return {
      installed: false,
      error: failureMessage(result, `Could not read ${fallbackLabel} install status.`),
    }
  }
  return {
    installed: Boolean(parsed.installed),
    ...(typeof parsed.version === 'string' ? { version: parsed.version } : {}),
    ...(typeof parsed.path === 'string' ? { path: parsed.path } : {}),
  }
}

function adapterLabel(kind, localVersions = []) {
  const local = localVersions.find((entry) => entry.id === kind)
  if (local && typeof local.label === 'string' && local.label) return local.label
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} adapter`
}

function collectInstalledAdapters(adaptersResult, localVersions, claraInstalled) {
  if (!claraInstalled) return []
  const localAdapters = localVersions.filter((entry) => entry.adapter === true)
  const report = adaptersResult.ok ? extractJson(adaptersResult.output) : null
  if (!report || !Array.isArray(report.adapters)) {
    const error = failureMessage(adaptersResult, 'Could not read installed adapters.')
    return localAdapters.map((entry) => ({
      id: entry.id,
      label: entry.label,
      error,
    }))
  }

  const installed = []
  const seen = new Set()
  for (const entry of report.adapters) {
    if (!entry || typeof entry !== 'object') continue
    const kind = typeof entry.kind === 'string' ? entry.kind.trim() : ''
    if (!kind || seen.has(kind)) continue
    seen.add(kind)
    const path =
      typeof entry.path === 'string' && entry.path
        ? entry.path
        : entry.container && typeof entry.container.name === 'string'
          ? `container ${entry.container.name}`
          : undefined
    installed.push({
      id: kind,
      label: adapterLabel(kind, localVersions),
      installed: true,
      ...(typeof entry.version === 'string' && entry.version ? { version: entry.version } : {}),
      ...(path ? { path } : {}),
    })
  }
  for (const entry of localAdapters) {
    if (seen.has(entry.id)) continue
    installed.push({ id: entry.id, label: entry.label, installed: false })
  }
  return installed
}

async function collectClara(run, localVersions = []) {
  const [versionResult, servicesResult, desktopResult, tuiResult, adaptersResult] =
    await Promise.all([
      run('clara', ['version'], 5_000),
      run('clara', ['services', 'status', '--json'], 10_000),
      run('clara', ['interfaces', 'desktop', 'status', '--json'], 8_000),
      run('clara', ['interfaces', 'tui', 'status', '--json'], 8_000),
      run('clara', ['adapters', 'list', '--json'], 10_000),
    ])

  const installed = versionResult.ok
  const version = installed ? firstLine(versionResult.output) : undefined
  const servicesReport = servicesResult.ok ? extractJson(servicesResult.output) : null

  const installedTools = [
    {
      id: 'cli',
      label: 'CLI',
      installed,
      ...(version ? { version } : {}),
      ...(installed
        ? {}
        : { error: failureMessage(versionResult, 'clara command is not installed.') }),
    },
    { id: 'desktop', label: 'Desktop', ...parseInstalledTool(desktopResult, 'desktop') },
    { id: 'tui', label: 'TUI', ...parseInstalledTool(tuiResult, 'TUI') },
    ...collectInstalledAdapters(adaptersResult, localVersions, installed),
  ]

  const services = Array.isArray(servicesReport?.services)
    ? servicesReport.services.map((service) => ({
        name: String(service.name ?? 'unknown'),
        state: String(service.state ?? service.observed ?? 'unknown'),
        observed: service.observed ?? null,
        desired: Boolean(service.desired),
        reachable: Boolean(service.reachable),
        url: typeof service.url === 'string' ? service.url : null,
        port: typeof service.port === 'number' ? service.port : null,
        pid: typeof service.pid === 'number' ? service.pid : null,
        version: typeof service.version === 'string' ? service.version : null,
        actualVersion: typeof service.actualVersion === 'string' ? service.actualVersion : null,
        expectedVersion:
          typeof service.expectedVersion === 'string' ? service.expectedVersion : null,
        drift: Boolean(service.drift),
        managed: Boolean(service.managed),
      }))
    : []

  let error
  if (!installed) {
    error = 'The installed clara command is not available. Service controls are disabled.'
  } else if (!servicesReport) {
    error = `Could not read Clara services: ${failureMessage(servicesResult, 'unexpected output')}`
  }

  return {
    clara: {
      installed,
      ...(version ? { version } : {}),
      ...(typeof servicesReport?.generatedAt === 'string'
        ? { generatedAt: servicesReport.generatedAt }
        : {}),
      services,
      ...(error ? { error } : {}),
    },
    installedTools,
  }
}

function collectLocalVersions(root) {
  const versions = []
  for (const source of LOCAL_VERSION_SOURCES) {
    const adapter = source.path.startsWith('apps/adapters/')
    try {
      const manifest = JSON.parse(readFileSync(join(root, source.path), 'utf8'))
      versions.push({
        id: source.id,
        label: source.label,
        ...(adapter ? { adapter: true } : {}),
        version: typeof manifest.version === 'string' ? manifest.version : 'unknown',
      })
    } catch {
      versions.push({
        id: source.id,
        label: source.label,
        ...(adapter ? { adapter: true } : {}),
        version: 'unavailable',
      })
    }
  }
  return versions
}

function publicReleaseSnapshot(snapshot) {
  if (!snapshot) return { state: 'idle' }
  const copy = { ...snapshot }
  if (Array.isArray(snapshot.artifacts)) {
    copy.artifacts = snapshot.artifacts.map((artifact) => ({
      id: artifact.id,
      label: artifact.label,
      localVersion: artifact.localVersion,
      latest: artifact.latest ? { ...artifact.latest } : null,
      state: artifact.state,
      ...(artifact.reason ? { reason: artifact.reason } : {}),
    }))
  }
  if (snapshot.registry) copy.registry = { ...snapshot.registry }
  if (snapshot.summary) copy.summary = { ...snapshot.summary }
  if (Array.isArray(snapshot.warnings)) copy.warnings = [...snapshot.warnings]
  return copy
}

export class ReleaseCache {
  constructor({
    root,
    env = process.env,
    platform = process.platform,
    spawnImpl,
    now = Date.now,
    onChange = () => {},
    timeoutMs = 90_000,
  }) {
    this.root = root
    this.env = env
    this.platform = platform
    this.spawnImpl = spawnImpl
    this.now = now
    this.onChange = onChange
    this.timeoutMs = timeoutMs
    this.state = { state: 'idle' }
    this.pending = null
    this.controller = null
  }

  snapshot() {
    return publicReleaseSnapshot(this.state)
  }

  refresh() {
    if (this.pending) return this.pending
    this.state = { ...this.state, state: 'loading' }
    this.onChange()
    const controller = new AbortController()
    this.controller = controller
    this.pending = this.load(controller.signal).finally(() => {
      this.pending = null
      if (this.controller === controller) this.controller = null
      this.onChange()
    })
    return this.pending
  }

  shutdown() {
    this.controller?.abort()
  }

  async load(signal) {
    const checkedAt = new Date(this.now()).toISOString()
    const result = await runCaptured({
      command: 'pnpm',
      args: ['task', 'release', 'status', '--json'],
      cwd: this.root,
      env: this.env,
      platform: this.platform,
      spawnImpl: this.spawnImpl,
      timeoutMs: this.timeoutMs,
      maxBytes: 2 * 1024 * 1024,
      signal,
    })
    if (signal.aborted) return
    const report = result.ok ? extractJson(result.output) : null
    if (!report || !Array.isArray(report.artifacts)) {
      const detail = result.timedOut
        ? 'Release status timed out.'
        : !result.ok
          ? failureMessage(result, 'Release status failed.')
          : 'Release status returned invalid JSON.'
      this.state = {
        ...this.state,
        state: 'error',
        checkedAt,
        error: detail,
      }
      return
    }
    this.state = {
      state: 'ready',
      checkedAt,
      ...(typeof report.generatedAt === 'string' ? { generatedAt: report.generatedAt } : {}),
      ...(Array.isArray(report.warnings) ? { warnings: report.warnings } : {}),
      ...(report.summary && typeof report.summary === 'object' ? { summary: report.summary } : {}),
      artifacts: report.artifacts,
      ...(report.registry && typeof report.registry === 'object'
        ? { registry: report.registry }
        : {}),
    }
  }
}

export async function collectState({
  root,
  env = process.env,
  platform = process.platform,
  spawnImpl,
  now = Date.now,
  timeoutMs = 10_000,
  registrySnapshot,
  releaseSnapshot = { state: 'idle' },
  storageSnapshot = { state: 'idle' },
  activity = { active: null, recent: [] },
}) {
  const resolvedRoot = resolve(root)
  const run = (command, args, commandTimeout = timeoutMs) =>
    runCaptured({
      command,
      args,
      cwd: resolvedRoot,
      env,
      platform,
      spawnImpl,
      timeoutMs: commandTimeout,
      maxBytes: 128 * 1024,
    })

  const localVersions = collectLocalVersions(resolvedRoot)
  const [checkout, claraState, registry] = await Promise.all([
    collectCheckout(resolvedRoot, run),
    collectClara(run, localVersions),
    registrySnapshot ?? Promise.resolve(null),
  ])

  return {
    schemaVersion: 1,
    generatedAt: new Date(now()).toISOString(),
    platform,
    checkout,
    clara: claraState.clara,
    versions: {
      local: localVersions,
      installed: claraState.installedTools,
    },
    releases: publicReleaseSnapshot(releaseSnapshot),
    storage: storageSnapshot,
    registry,
    activity,
  }
}
