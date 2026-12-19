import {
  REGISTRY_SOURCE_ID_PATTERN,
  RegistrySourceClient,
  normalizeRegistryBaseUrl,
  registryConfigPath,
  registrySources,
  withOfficialRegistryOverride,
  type RegistrySource,
  type RegistrySourceHealth,
} from '@clara/registry'
import { readAdapterRecords } from '../adapters/state.ts'
import { resolvePaths } from '../paths.ts'
import {
  isOfficialSource,
  readCliRegistryConfig,
  withOfficialPublicKey,
  writeCliRegistryConfig,
} from '../registry/config.ts'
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
  const config = readCliRegistryConfig()
  if (config.registries[id]) throw new Error(`registry source "${id}" already exists`)
  const url = normalizeRegistryBaseUrl(rawUrl, `registry source "${id}" URL`)
  const priority = priorityOption(parsed.options.get('priority'))
  const trusted = parsed.flags.has('trusted')
  const source: RegistrySource = {
    id,
    url,
    priority,
    trusted,
    enabled: true,
  }

  let health: RegistrySourceHealth | undefined
  let providers: string[] = []
  if (!parsed.flags.has('no-check')) {
    const set = createRegistrySet({ sources: [source] })
    const [status] = await set.status()
    health = status
    if (!status || status.status === 'invalid' || status.status === 'unreachable') {
      const detail = status?.errors.join('; ') || 'the source could not be checked'
      throw new Error(`registry source "${id}" did not validate: ${detail}`)
    }
    providers = await inspectProviders(source)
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

  config.registries[id] = {
    url,
    priority,
    trusted,
    enabled: true,
  }
  writeCliRegistryConfig(config)
  return printWriteResult(parsed, {
    action: 'added',
    id,
    url,
    priority,
    trusted,
    ...(health
      ? {
          status: health.status,
          signed: health.signed,
          providers: health.counts.providers,
          packages: health.counts.packages,
          versions: health.counts.versions,
        }
      : {}),
    ...(providers.length > 0 ? { providerIds: providers } : {}),
  })
}

async function listRegistries(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  if (parsed.positionals.length > 0) throw new Error('usage: clara registry list [--json]')
  const config = withOfficialRegistryOverride(readCliRegistryConfig())
  const set = createRegistrySet({ config: withOfficialPublicKey(config) })
  const health = new Map((await set.status()).map((entry) => [entry.source, entry]))
  const rows: SourceStatus[] = registrySources(config).map((source) => {
    const status = health.get(source.id)
    return {
      id: source.id,
      url: source.url,
      priority: source.priority,
      trusted: source.trusted,
      enabled: source.enabled,
      status: source.enabled ? (status?.status ?? 'unchecked') : 'disabled',
      signed: status?.signed ?? false,
      verified: status?.verified ?? false,
      providers: status?.counts.providers ?? 0,
      packages: status?.counts.packages ?? 0,
      versions: status?.counts.versions ?? 0,
      errors: status?.errors ?? [],
    }
  })

  if (parsed.flags.has('json')) {
    console.log(
      JSON.stringify({ schemaVersion: 1, path: registryConfigPath(), registries: rows }, null, 2)
    )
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

async function checkRegistries(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const config = withOfficialRegistryOverride(readCliRegistryConfig())
  const requested = parsed.positionals
  for (const id of requested) {
    if (!config.registries[id]) throw new Error(`registry source "${id}" is not configured`)
  }
  const selected = registrySources(config)
    .filter((source) => (requested.length > 0 ? requested.includes(source.id) : source.enabled))
    .map((source) => (source.enabled ? source : { ...source, enabled: true }))
  if (selected.length === 0) {
    console.log('No registry sources are enabled.')
    return 0
  }
  const selectedConfig = { schemaVersion: 1 as const, registries: toConfig(selected) }
  const resolvedConfig = selected.some((source) => isOfficialSource(source.id))
    ? withOfficialPublicKey(selectedConfig)
    : selectedConfig
  const set = createRegistrySet({ config: resolvedConfig })
  const status = await set.status()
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

async function removeRegistry(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const [id, ...extra] = parsed.positionals
  if (!id || extra.length > 0) throw new Error('usage: clara registry remove <id>')
  if (isOfficialSource(id)) throw new Error('the official registry source cannot be removed')
  const config = readCliRegistryConfig()
  if (!config.registries[id]) throw new Error(`registry source "${id}" is not configured`)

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
  delete config.registries[id]
  writeCliRegistryConfig(config)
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
  const config = readCliRegistryConfig()
  const source = config.registries[id]
  if (!source) throw new Error(`registry source "${id}" is not configured`)
  source.enabled = enabled
  writeCliRegistryConfig(config)
  return printWriteResult(parsed, { action: enabled ? 'enabled' : 'disabled', id })
}

async function setPriority(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const [id, rawPriority, ...extra] = parsed.positionals
  if (!id || !rawPriority || extra.length > 0) {
    throw new Error('usage: clara registry set-priority <id> <n>')
  }
  const config = readCliRegistryConfig()
  const source = config.registries[id]
  if (!source) throw new Error(`registry source "${id}" is not configured`)
  const priority = priorityOption(rawPriority)
  source.priority = priority
  writeCliRegistryConfig(config)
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

function toConfig(sources: readonly RegistrySource[]) {
  const registries: Record<string, Omit<RegistrySource, 'id'>> = {}
  for (const source of sources) {
    registries[source.id] = {
      url: source.url,
      priority: source.priority,
      trusted: source.trusted,
      enabled: source.enabled,
      ...(source.publicKey ? { publicKey: source.publicKey } : {}),
    }
  }
  return registries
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
