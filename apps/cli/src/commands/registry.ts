import { ClaraApiError, type ClaraClient } from '@clara/api-client'
import {
  REGISTRY_SOURCE_ID_PATTERN,
  RegistryAdminError,
  RegistrySourceAdmin,
  RegistrySourceClient,
  normalizeRegistryBaseUrl,
  registryConfigPath,
  type RegistrySource,
  type RegistrySourceAdminStatus,
  type RegistrySourceHealth,
  type RegistrySourceView,
} from '@clara/registry'
import { readAdapterRecords } from '../adapters/state.ts'
import { resolveHubClient } from '../hub/client.ts'
import { resolvePaths } from '../paths.ts'
import { isOfficialSource, registryCacheDir } from '../registry/config.ts'
import { createRegistrySet } from '../registry/set.ts'
import { dim } from '../ui/color.ts'
import { success, warn } from '../ui/index.ts'
import { renderTable } from '../ui/table.ts'
import { parseFlags } from './flags.ts'
import { runInstallCommand } from './install.ts'

const DEFAULT_PRIORITY = 1_000

const REGISTRY_HELP = `Clara registry sources and package installs

Usage:
  clara registry list [--json]
  clara registry add <id> <url> [--priority <n>] [--trusted] [--no-check] [--json]
  clara registry remove <id> [--json]
  clara registry check [id...] [--json]
  clara registry enable <id> [--json]
  clara registry disable <id> [--json]
  clara registry set-priority <id> <n> [--json]
  clara registry install [<registry>/]<provider>/<section>/<product>[@<version>] [options]

Install options:
  --registry <id>      registry source
  --provider <id>      provider id, usually clara
  --section <section>  core, interfaces, adapters, plugins, or themes
  --target <target>    platform target such as linux-x64
  --version <version>  exact version or range
  --all                list every matching candidate and exit
  --json               machine-readable output where supported

Sources are stored in ~/.config/clara/config.json (or CLARA_CONFIG_DIR).
The built-in official source is always present and cannot be removed or disabled.
Higher priority wins when two trusted sources publish the same package.`

export function renderRegistryHelp(): string {
  return REGISTRY_HELP
}

type SourceStatus = {
  id: string
  url: string
  priority: number
  trusted: boolean
  enabled: boolean
  status: string
  signed: boolean
  verified: boolean
  providers: number
  packages: number
  versions: number
  errors: string[]
}

type HubReady = Extract<ReturnType<typeof resolveHubClient>, { status: 'ready' }>
type HubCheckResult = Awaited<ReturnType<ClaraClient['registry']['check']>>
type CheckHealth = Omit<RegistrySourceHealth, 'status'> & { status: RegistrySourceAdminStatus }

function requireHubOrLocal(): HubReady | 'local' {
  const hub = resolveHubClient()
  if (hub.status === 'ready') return hub
  if (hub.status === 'unavailable') throw new Error(hub.message)
  return 'local'
}

function sourceRow(source: RegistrySourceView): SourceStatus {
  return {
    id: source.id,
    url: source.url,
    priority: source.priority,
    trusted: source.trusted,
    enabled: source.enabled,
    status: source.enabled ? source.status : 'disabled',
    signed: source.signed ?? false,
    verified: source.verified ?? false,
    providers: source.counts?.providers ?? 0,
    packages: source.counts?.packages ?? 0,
    versions: source.counts?.versions ?? 0,
    errors: source.errors,
  }
}

function healthFields(source: RegistrySourceView | undefined): Record<string, unknown> {
  if (!source) return {}
  return {
    status: source.status,
    signed: source.signed ?? false,
    ...(source.counts
      ? {
          providers: source.counts.providers,
          packages: source.counts.packages,
          versions: source.counts.versions,
        }
      : {}),
  }
}

function checkHealth(source: RegistrySourceView): CheckHealth {
  return {
    source: source.id,
    url: source.url,
    status: source.status,
    checkedAt: source.checkedAt ?? new Date().toISOString(),
    signed: source.signed ?? false,
    verified: source.verified ?? false,
    fromCache: source.fromCache ?? false,
    stale: source.stale ?? false,
    counts: source.counts ?? {
      sections: 0,
      providers: 0,
      packages: 0,
      versions: 0,
      artifacts: 0,
      themes: 0,
      plugins: 0,
    },
    errors: source.errors,
  }
}

function mapRegistryError(cause: unknown, id: string): never {
  if (
    (cause instanceof ClaraApiError || cause instanceof RegistryAdminError) &&
    cause.code === 'registry_source_not_found'
  ) {
    throw new Error(`registry source "${id}" is not configured`)
  }
  if (
    (cause instanceof ClaraApiError || cause instanceof RegistryAdminError) &&
    cause.code === 'registry_source_exists'
  ) {
    throw new Error(`registry source "${id}" already exists`)
  }
  throw cause
}

function localRegistryAdmin(): RegistrySourceAdmin {
  return new RegistrySourceAdmin({
    path: registryConfigPath(),
    cacheDir: registryCacheDir(),
  })
}

function printListRegistries(
  parsed: ReturnType<typeof parseFlags>,
  rows: SourceStatus[],
  path: string
): number {
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify({ schemaVersion: 1, path, registries: rows }, null, 2))
    return 0
  }
  console.log(
    renderTable(rows, [
      { header: 'ID', value: (row) => row.id },
      { header: 'PRIORITY', value: (row) => String(row.priority), align: 'right' },
      { header: 'STATUS', value: (row) => statusLabel(row) },
      { header: 'TRUSTED', value: (row) => (row.trusted ? 'yes' : 'no') },
      { header: 'PROVIDERS', value: (row) => String(row.providers), align: 'right' },
      { header: 'PACKAGES', value: (row) => String(row.packages), align: 'right' },
      { header: 'URL', value: (row) => row.url },
    ])
  )
  for (const row of rows) {
    if (row.errors.length > 0) console.error(warn(`${row.id}: ${row.errors.join('; ')}`))
  }
  return rows.some(
    (row) => row.enabled && (row.status === 'unreachable' || row.status === 'invalid')
  )
    ? 1
    : 0
}

function printCheckRegistries(
  parsed: ReturnType<typeof parseFlags>,
  status: CheckHealth[]
): number {
  const rows = status.map((health) => ({
    id: health.source,
    status: health.status,
    signed: health.signed ? 'yes' : 'no',
    providers: String(health.counts.providers),
    packages: String(health.counts.packages),
    url: health.url,
    errors: health.errors.join('; '),
  }))
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify({ schemaVersion: 1, registries: status }, null, 2))
  } else {
    console.log(
      renderTable(rows, [
        { header: 'ID', value: (row) => row.id },
        { header: 'STATUS', value: (row) => row.status },
        { header: 'SIGNED', value: (row) => row.signed },
        { header: 'PROVIDERS', value: (row) => row.providers, align: 'right' },
        { header: 'PACKAGES', value: (row) => row.packages, align: 'right' },
        { header: 'URL', value: (row) => row.url },
      ])
    )
    for (const row of rows) {
      if (row.errors) console.error(warn(`${row.id}: ${row.errors}`))
    }
  }
  return status.every((entry) => entry.status !== 'invalid' && entry.status !== 'unreachable')
    ? 0
    : 1
}

export async function runRegistryCommand(args: readonly string[]): Promise<number> {
  const [sub = '', ...rest] = args
  if (sub === '' || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(REGISTRY_HELP)
    return 0
  }
  if (sub === 'add') return addRegistry(rest)
  if (sub === 'list') return listRegistries(rest)
  if (sub === 'remove') return removeRegistry(rest)
  if (sub === 'check') return checkRegistries(rest)
  if (sub === 'enable') return setEnabled(rest, true)
  if (sub === 'disable') return setEnabled(rest, false)
  if (sub === 'set-priority') return setPriority(rest)
  if (sub === 'install') return runInstallCommand(rest)
  throw new Error(`unknown registry command: ${sub} (try \`clara registry --help\`)`)
}

async function addRegistry(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const [id, rawUrl, ...extra] = parsed.positionals
  if (!id || !rawUrl || extra.length > 0) {
    throw new Error(
      'usage: clara registry add <id> <url> [--priority <n>] [--trusted] [--no-check]'
    )
  }
  if (!REGISTRY_SOURCE_ID_PATTERN.test(id)) {
    throw new Error('registry source id must be 1-32 lowercase letters, numbers, or dashes')
  }
  const url = normalizeRegistryBaseUrl(rawUrl, `registry source "${id}" URL`)
  const priority = priorityOption(parsed.options.get('priority'))
  const trusted = parsed.flags.has('trusted')
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    const result = await hub.client.registry.add({
      id,
      url,
      priority,
      trusted,
      enabled: true,
    })
    const added = result.sources.find((entry) => entry.id === id)
    if (
      !parsed.flags.has('no-check') &&
      added &&
      (added.status === 'invalid' || added.status === 'unreachable')
    ) {
      const detail = added.errors.join('; ') || 'the source could not be checked'
      try {
        await hub.client.registry.remove({ id })
      } catch {
        // The invalid source stays; the command still reports the validation failure.
      }
      throw new Error(`registry source "${id}" did not validate: ${detail}`)
    }
    return printWriteResult(parsed, {
      action: 'added',
      id,
      url,
      priority,
      trusted,
      ...healthFields(added),
    })
  }

  let providers: string[] = []
  if (!parsed.flags.has('no-check')) {
    const set = createRegistrySet({ sources: [{ id, url, priority, trusted, enabled: true }] })
    const [status] = await set.status()
    if (!status || status.status === 'invalid' || status.status === 'unreachable') {
      const detail = status?.errors.join('; ') || 'the source could not be checked'
      throw new Error(`registry source "${id}" did not validate: ${detail}`)
    }
    providers = await inspectProviders({ id, url, priority, trusted, enabled: true })
    if (providers.includes('clara')) {
      if (!trusted) {
        console.error(
          warn(
            `"${id}" publishes provider clara without --trusted; its Clara packages will be ignored.`
          )
        )
      } else {
        console.error(
          warn(
            `"${id}" publishes provider clara and is trusted; it may shadow the official source at priority ${priority}.`
          )
        )
      }
    }
  }

  const admin = localRegistryAdmin()
  let result
  try {
    result = await admin.addSource({ id, url, priority, trusted, enabled: true })
  } catch (cause) {
    mapRegistryError(cause, id)
  }
  const added = result.sources.find((entry) => entry.id === id)
  return printWriteResult(parsed, {
    action: 'added',
    id,
    url,
    priority,
    trusted,
    ...(parsed.flags.has('no-check') ? {} : healthFields(added)),
    ...(providers.length > 0 ? { providerIds: providers } : {}),
  })
}

async function listRegistries(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  if (parsed.positionals.length > 0) throw new Error('usage: clara registry list [--json]')
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    const result = await hub.client.registry.sources()
    return printListRegistries(parsed, result.sources.map(sourceRow), result.path)
  }
  const result = await localRegistryAdmin().sources()
  return printListRegistries(parsed, result.sources.map(sourceRow), result.path)
}

async function checkRegistries(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    const requested = parsed.positionals
    if (requested.length > 0) {
      const status: CheckHealth[] = []
      for (const id of requested) {
        try {
          const result: HubCheckResult = await hub.client.registry.check({ id })
          status.push(checkHealth(result.source))
        } catch (cause) {
          mapRegistryError(cause, id)
        }
      }
      return printCheckRegistries(parsed, status)
    }
    const result = await hub.client.registry.sources({ refresh: true })
    const status = result.sources.filter((source) => source.enabled).map(checkHealth)
    if (status.length === 0) {
      console.log('No registry sources are enabled.')
      return 0
    }
    return printCheckRegistries(parsed, status)
  }
  const admin = localRegistryAdmin()
  const requested = parsed.positionals
  if (requested.length > 0) {
    const status: CheckHealth[] = []
    for (const id of requested) {
      try {
        status.push(checkHealth(await admin.checkSource(id)))
      } catch (cause) {
        mapRegistryError(cause, id)
      }
    }
    return printCheckRegistries(parsed, status)
  }
  const result = await admin.sources(true)
  const status = result.sources.filter((source) => source.enabled).map(checkHealth)
  if (status.length === 0) {
    console.log('No registry sources are enabled.')
    return 0
  }
  return printCheckRegistries(parsed, status)
}

async function removeRegistry(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const [id, ...extra] = parsed.positionals
  if (!id || extra.length > 0) throw new Error('usage: clara registry remove <id>')
  if (isOfficialSource(id)) throw new Error('the official registry source cannot be removed')
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    const adapters = Object.values(readAdapterRecords(resolvePaths()).adapters).filter(
      (record) => record?.registryId === id
    )
    if (adapters.length > 0) {
      console.error(
        warn(
          `${adapters.map((record) => record?.kind).join(', ')} installed from "${id}"; ` +
            `upgrade them with --registry official or add the source again before removing it.`
        )
      )
    }
    try {
      await hub.client.registry.remove({ id })
    } catch (cause) {
      mapRegistryError(cause, id)
    }
    return printWriteResult(parsed, { action: 'removed', id })
  }
  const adapters = Object.values(readAdapterRecords(resolvePaths()).adapters).filter(
    (record) => record?.registryId === id
  )
  if (adapters.length > 0) {
    console.error(
      warn(
        `${adapters.map((record) => record?.kind).join(', ')} installed from "${id}"; ` +
          `upgrade them with --registry official or add the source again before removing it.`
      )
    )
  }
  try {
    await localRegistryAdmin().deleteSource(id)
  } catch (cause) {
    mapRegistryError(cause, id)
  }
  return printWriteResult(parsed, { action: 'removed', id })
}

async function setEnabled(args: readonly string[], enabled: boolean): Promise<number> {
  const parsed = parseFlags(args)
  const [id, ...extra] = parsed.positionals
  if (!id || extra.length > 0) {
    throw new Error(`usage: clara registry ${enabled ? 'enable' : 'disable'} <id>`)
  }
  if (!enabled && isOfficialSource(id)) {
    throw new Error('the official registry source cannot be disabled')
  }
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    try {
      await hub.client.registry.update({ id, enabled })
    } catch (cause) {
      mapRegistryError(cause, id)
    }
    return printWriteResult(parsed, { action: enabled ? 'enabled' : 'disabled', id })
  }
  try {
    await localRegistryAdmin().updateSource(id, { enabled })
  } catch (cause) {
    mapRegistryError(cause, id)
  }
  return printWriteResult(parsed, { action: enabled ? 'enabled' : 'disabled', id })
}

async function setPriority(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const [id, rawPriority, ...extra] = parsed.positionals
  if (!id || !rawPriority || extra.length > 0) {
    throw new Error('usage: clara registry set-priority <id> <n>')
  }
  const priority = priorityOption(rawPriority)
  const hub = requireHubOrLocal()
  if (hub !== 'local') {
    try {
      await hub.client.registry.update({ id, priority })
    } catch (cause) {
      mapRegistryError(cause, id)
    }
    return printWriteResult(parsed, { action: 'priority', id, priority })
  }
  try {
    await localRegistryAdmin().updateSource(id, { priority })
  } catch (cause) {
    mapRegistryError(cause, id)
  }
  return printWriteResult(parsed, { action: 'priority', id, priority })
}

function priorityOption(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PRIORITY
  if (!value.trim()) throw new Error('--priority must be an integer')
  const priority = Number(value)
  if (!Number.isSafeInteger(priority)) throw new Error('--priority must be an integer')
  return priority
}

function printWriteResult(
  parsed: ReturnType<typeof parseFlags>,
  value: Record<string, unknown>
): number {
  if (parsed.flags.has('json')) {
    console.log(JSON.stringify({ schemaVersion: 1, ...value }, null, 2))
    return 0
  }
  const action = String(value.action)
  const id = String(value.id)
  if (action === 'added') {
    console.log(success(`Added registry source ${id} (${String(value.url)}).`))
    if (value.status !== undefined) {
      console.log(
        dim(
          `  ${String(value.status)}, signed ${value.signed ? 'yes' : 'no'}, ` +
            `${String(value.providers)} provider(s), ${String(value.packages)} package(s)`
        )
      )
    }
  } else if (action === 'removed') {
    console.log(success(`Removed registry source ${id}.`))
  } else if (action === 'enabled') {
    console.log(success(`Enabled registry source ${id}.`))
  } else if (action === 'disabled') {
    console.log(success(`Disabled registry source ${id}.`))
  } else if (action === 'priority') {
    console.log(success(`Set registry source ${id} priority to ${String(value.priority)}.`))
  } else {
    console.log(success(`${action}: ${id}`))
  }
  return 0
}

function statusLabel(row: SourceStatus): string {
  if (!row.enabled) return 'disabled'
  if (row.status === 'ok') return row.signed ? 'ok' : 'unsigned'
  return row.status
}

/** Read the provider ids a source publishes, for the add warning and list detail. */
async function inspectProviders(source: RegistrySource): Promise<string[]> {
  const client = new RegistrySourceClient({ source })
  const master = await client.fetchMasterIndex()
  const providers = new Set<string>()
  for (const [section, ref] of Object.entries(master.value.sections)) {
    if (!ref || section === 'core') continue
    const index = await client.fetchSectionIndex(ref, master.url)
    for (const provider of Object.keys(index.value.providers ?? {})) providers.add(provider)
  }
  return [...providers].sort()
}
