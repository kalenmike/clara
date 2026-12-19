import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  REGISTRY_PRODUCT_ID_PATTERN,
  REGISTRY_SOURCE_ID_PATTERN,
  REGISTRY_VERSION_PATTERN,
  isRegistrySection,
  type RegistryCandidate,
  type RegistryResolution,
  type RegistrySection,
  type RegistrySet,
} from '@clara/registry'
import { checkForUpdate, defaultBinDir, installLatest } from '@clara/release'
import { parseThemeFile, THEME_SCHEMA_VERSION } from '@clara/theme'
import { resolvePaths, type ClaraPaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import { liveState } from '../service/lifecycle.ts'
import { restartInstalledStack, withRestartFailureDetail } from '../service/restart.ts'
import { refreshInstalledLoginService } from '../service-manager/refresh.ts'
import { createRegistrySet } from '../registry/set.ts'
import { dim, green } from '../ui/color.ts'
import { failure, muted, success, warn } from '../ui/index.ts'
import { renderTable } from '../ui/table.ts'
import { parseFlags, type Flags } from './flags.ts'
import { runAdapterInstall } from './adapter-install.ts'
import { installDesktopCandidate, installTuiCandidate } from '../release/interfaces.ts'
import { coreSourceForCandidate } from '../upgrades/registry.ts'

const INSTALL_HELP = `Install a Clara package from the registry

Usage:
  clara registry install [<registry>/]<provider>/<section>/<product>[@<version>] [options]

Options:
  --registry <id>      registry source (official, dev, or a configured id)
  --provider <id>      provider id, usually clara
  --section <section>  core, interfaces, adapters, plugins, or themes
  --target <target>    platform target such as linux-x64
  --version <version>  exact version or range
  --all                list every matching candidate and exit
  --json               machine-readable output where supported

With no section, Clara resolves a bare product across every source. Ambiguous
or missing matches list candidates and exit non-zero.`

export function renderInstallHelp(): string {
  return INSTALL_HELP
}

export type ParsedInstallSpec = {
  registry?: string
  provider?: string
  section?: RegistrySection
  product: string
  version?: string
}

type ResolvedInstallSpec = ParsedInstallSpec & { target: string }

export function parseInstallSpec(input: string, flags: Flags): ParsedInstallSpec {
  let productPart = input.trim()
  let version: string | undefined
  const at = productPart.lastIndexOf('@')
  if (at >= 0) {
    version = productPart.slice(at + 1)
    productPart = productPart.slice(0, at)
    if (!version || version.includes('@')) throw invalid(input)
  }

  const parts = productPart.split('/')
  if (parts.length === 0 || parts.some((part) => part.trim().length === 0)) throw invalid(input)
  const [first, second, third, fourth, ...rest] = parts
  if (rest.length > 0) throw invalid(input)

  const spec: ParsedInstallSpec = { product: '' }
  if (parts.length === 1) {
    spec.product = first!
  } else if (parts.length === 2) {
    if (isRegistrySection(first!)) {
      spec.section = first as RegistrySection
      spec.product = second!
    } else {
      spec.provider = first
      spec.product = second!
    }
  } else if (parts.length === 3) {
    spec.provider = first
    spec.section = requireSection(second!, input)
    spec.product = third!
  } else {
    spec.registry = requireId(first!, 'registry', input)
    spec.provider = requireId(second!, 'provider', input)
    spec.section = requireSection(third!, input)
    spec.product = requireId(fourth!, 'product', input)
  }

  if (spec.registry && !REGISTRY_SOURCE_ID_PATTERN.test(spec.registry)) throw invalid(input)
  if (spec.provider && !REGISTRY_PRODUCT_ID_PATTERN.test(spec.provider)) throw invalid(input)
  if (!REGISTRY_PRODUCT_ID_PATTERN.test(spec.product)) throw invalid(input)

  const overrideRegistry = flags.options.get('registry')
  const overrideProvider = flags.options.get('provider')
  const overrideSection = flags.options.get('section')
  const overrideVersion = flags.options.get('version')
  if (overrideRegistry) spec.registry = requireId(overrideRegistry, 'registry', input)
  if (overrideProvider) spec.provider = requireId(overrideProvider, 'provider', input)
  if (overrideSection) spec.section = requireSection(overrideSection, input)
  if (overrideVersion) version = overrideVersion
  if (version) {
    if (!validVersionRequest(version)) throw new Error(`invalid version "${version}"`)
    spec.version = version
  }
  return spec
}

export async function runInstallCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  if (parsed.flags.has('help')) {
    console.log(INSTALL_HELP)
    return 0
  }
  if (parsed.positionals.length === 0) {
    console.log(INSTALL_HELP)
    return 1
  }
  if (parsed.positionals.length > 1)
    throw new Error('usage: clara registry install <spec> [options]')
  const spec = parseInstallSpec(parsed.positionals[0]!, parsed)
  const json = parsed.flags.has('json')
  const all = parsed.flags.has('all')
  const target = parsed.options.get('target')
  const set = createRegistrySet({ ...(target ? { target } : {}) })
  const resolution = await set.resolve(
    {
      ...(spec.registry ? { registry: spec.registry } : {}),
      ...(spec.provider ? { provider: spec.provider } : {}),
      ...(spec.section ? { section: spec.section } : {}),
      product: spec.product,
    },
    {
      ...(spec.version ? { version: spec.version } : {}),
      ...(target ? { target } : {}),
    }
  )

  const ambiguous = resolution.ambiguous || (!spec.provider && resolution.coordinates.length > 1)
  if (all) {
    printCandidates(resolution, json)
    return ambiguous || resolution.candidates.length === 0 ? 1 : 0
  }
  if (ambiguous || !resolution.candidate) {
    printCandidates(resolution, json)
    if (!json) {
      console.error(
        warn(
          ambiguous
            ? 'The product is ambiguous. Name a provider and section.'
            : 'No matching package was found.'
        )
      )
    }
    return 1
  }

  const candidate = resolution.candidate
  const resolved: ResolvedInstallSpec = {
    ...(candidate.source ? { registry: candidate.source } : {}),
    ...(candidate.provider ? { provider: candidate.provider } : {}),
    section: candidate.section,
    product: candidate.product,
    version: candidate.version,
    target: candidate.target,
  }
  if (!json) printResolved(resolved)
  return installCandidate(candidate, set, parsed, json)
}

async function installCandidate(
  candidate: RegistryCandidate,
  set: RegistrySet,
  parsed: Flags,
  json: boolean
): Promise<number> {
  if (candidate.section === 'adapters') {
    return runAdapterInstall([
      `${candidate.product}@${candidate.version}`,
      '--registry',
      candidate.source,
      ...(candidate.target ? ['--target', candidate.target] : []),
      ...(json ? ['--json'] : []),
    ])
  }

  if (candidate.section === 'interfaces') {
    if (candidate.product !== 'desktop' && candidate.product !== 'tui') {
      console.error(failure(`The ${candidate.product} interface has no installer yet.`))
      return 1
    }
    const label = candidate.product === 'tui' ? 'Clara Terminal' : 'Clara Desktop'
    try {
      const info =
        candidate.product === 'tui'
          ? await installTuiCandidate(candidate, {
              binDir: defaultBinDir(),
              ...(json ? {} : { onProgress: interfaceProgress(label) }),
            })
          : await installDesktopCandidate(candidate, {
              binDir: defaultBinDir(),
              ...(json ? {} : { onProgress: interfaceProgress(label) }),
            })
      if (json) console.log(JSON.stringify(info, null, 2))
      else {
        process.stdout.write('\r')
        console.log(success(`Installed ${label} ${info.version}.`))
        console.log(dim(`  ${info.path}`))
      }
      return 0
    } catch (cause) {
      if (json) console.log(JSON.stringify({ error: errorText(cause) }, null, 2))
      else console.error(failure(errorText(cause)))
      return 1
    }
  }

  if (candidate.section === 'core') {
    return installCore(candidate, parsed, json)
  }

  if (candidate.section === 'themes') {
    return installTheme(candidate, set, json)
  }

  if (candidate.section === 'plugins') {
    if (json) {
      console.log(
        JSON.stringify(
          {
            plugin: candidate.product,
            version: candidate.version,
            source: candidate.source,
            activation: 'unavailable',
            plugins: candidate.matchedPlugins,
          },
          null,
          2
        )
      )
    } else {
      console.log(
        warn(
          `Resolved plugin ${candidate.product} ${candidate.version} from ${candidate.source}, ` +
            'but plugin activation is not available yet.'
        )
      )
    }
    return 0
  }

  throw new Error(`Unsupported section: ${String(candidate.section)}`)
}

export async function installCore(
  candidate: RegistryCandidate,
  _parsed: Flags,
  json: boolean
): Promise<number> {
  const paths = resolvePaths()
  const wasRunning = Boolean(liveState(paths))
  let result
  try {
    const source = coreSourceForCandidate(candidate.source)
    const check = await checkForUpdate({
      paths,
      baseUrl: source.url,
      ...(source.publicKey ? { publicKey: source.publicKey } : {}),
    })
    if (candidate.version && check.manifest.version !== candidate.version) {
      console.error(
        failure(
          `The ${source.id} core manifest publishes ${check.manifest.version}, not ${candidate.version}. ` +
            'Run `clara upgrade` to install the latest core release.'
        )
      )
      return 1
    }
    result = await installLatest({
      paths,
      binDir: defaultBinDir(),
      baseUrl: source.url,
      registryId: candidate.source,
      registryUrl: source.url,
      ...(source.publicKey ? { publicKey: source.publicKey } : {}),
    })
  } catch (cause) {
    if (json) console.log(JSON.stringify({ error: errorText(cause) }, null, 2))
    else console.error(failure(errorText(cause)))
    return 1
  }
  if (candidate.version && result.version !== candidate.version) {
    console.error(
      failure(
        `The ${candidate.source} core registry resolved ${candidate.version}, but this machine runs ` +
          `${result.version}. Run \`clara update\` to inspect the published version.`
      )
    )
    return 1
  }
  if (!json) console.log(success(`Installed Clara ${result.version}.`))
  refreshLoginService(paths, result.binary, wasRunning)
  let restarted = true
  let restartError: string | undefined
  if (wasRunning) {
    const outcome = await restartInstalledStack({
      paths,
      ports: resolvePorts(),
      binary: result.binary,
      ...(json ? { log: () => {}, error: () => {} } : {}),
    })
    restarted = outcome.code === 0
    if (!restarted && outcome.failures.length > 0) {
      restartError = withRestartFailureDetail(
        'Clara was installed, but the stack did not restart.',
        outcome.failures
      )
    }
  }
  if (json) {
    console.log(
      JSON.stringify(
        wasRunning
          ? { ...result, restarted, ...(restartError ? { error: restartError } : {}) }
          : result,
        null,
        2
      )
    )
  }
  return restarted ? 0 : 1
}

/** Keep an installed login service on the active command before restarting. */
function refreshLoginService(paths: ClaraPaths, binary: string, detach: boolean): void {
  const result = refreshInstalledLoginService({
    paths,
    binDir: defaultBinDir(),
    fallbackExecPath: binary,
    detach,
  })
  if (result.errors.length > 0) {
    // Keep stdout clean for `clara registry install --json`; the install itself worked.
    console.error(
      warn(
        `The login service still points at the previous install: ${result.errors.join('; ')}. ` +
          'Run `clara setup` to repair the login service.'
      )
    )
  }
}

async function installTheme(
  candidate: RegistryCandidate,
  set: RegistrySet,
  json: boolean
): Promise<number> {
  if (candidate.themes.length === 0) {
    console.error(failure(`${candidate.product} ${candidate.version} has no theme files.`))
    return 1
  }
  const directory = join(resolvePaths().configDir, 'themes')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const written: string[] = []
  for (const [index, theme] of candidate.themes.entries()) {
    const file = await set.fetchTheme(candidate, theme)
    let parsed: unknown
    try {
      parsed = JSON.parse(file.bytes.toString('utf8'))
    } catch {
      console.error(failure(`Theme ${theme.file} is not valid JSON.`))
      return 1
    }
    const themeFile = parseThemeFile(parsed)
    if (!themeFile.ok) {
      const errors = themeFile.errors.map((error) => `${error.path} ${error.message}`).join('; ')
      console.error(failure(`Theme ${theme.file} is invalid: ${errors}`))
      return 1
    }
    const name = safeThemeName(
      theme.id ??
        (candidate.themes.length > 1 ? `${candidate.product}-${index + 1}` : candidate.product)
    )
    const path = join(directory, `${name}.json`)
    const stored = { schemaVersion: THEME_SCHEMA_VERSION, ...themeFile.value }
    writeFileSync(path, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 })
    written.push(path)
  }
  if (json) {
    console.log(
      JSON.stringify(
        { theme: candidate.product, version: candidate.version, files: written },
        null,
        2
      )
    )
  } else {
    console.log(success(`Installed ${candidate.product} ${candidate.version}.`))
    for (const path of written) console.log(`  ${path}`)
    console.log(muted('Import the file in Clara Settings → Appearance.'))
  }
  return 0
}

function printResolved(spec: ResolvedInstallSpec): void {
  console.log(dim(`registry  ${spec.registry ?? '-'}`))
  console.log(dim(`provider  ${spec.provider ?? '-'}`))
  console.log(dim(`section   ${spec.section ?? '-'}`))
  console.log(dim(`product   ${spec.product}`))
  console.log(dim(`version   ${spec.version ?? '-'}`))
  console.log(dim(`target    ${spec.target}`))
}

function printCandidates(resolution: RegistryResolution, json: boolean): void {
  if (json) {
    console.log(
      JSON.stringify(
        {
          schemaVersion: 1,
          query: resolution.queryText,
          ambiguous: resolution.ambiguous,
          coordinates: resolution.coordinates,
          candidates: resolution.candidates.map(candidateRow),
          ignored: resolution.ignored,
        },
        null,
        2
      )
    )
    return
  }
  if (resolution.candidates.length === 0) {
    console.log(dim(`No package matches ${resolution.queryText}.`))
    return
  }
  console.log(
    renderTable(resolution.candidates.map(candidateRow), [
      { header: 'COORDINATE', value: (row) => row.coordinate },
      { header: 'VERSION', value: (row) => row.version },
      { header: 'SOURCE', value: (row) => row.source },
      { header: 'PRIORITY', value: (row) => String(row.priority), align: 'right' },
      { header: 'STATUS', value: (row) => row.status },
    ])
  )
}

function interfaceProgress(label: string) {
  return (received: number, total: number) => {
    if (!process.stdout.isTTY || total <= 0) return
    process.stdout.write(`\rDownloading ${label} ${Math.round((received / total) * 100)}%`)
  }
}

function candidateRow(candidate: RegistryCandidate) {
  return {
    coordinate: [candidate.provider ?? '', candidate.section, candidate.product]
      .filter(Boolean)
      .join('/'),
    version: candidate.version,
    source: candidate.source,
    priority: candidate.priority,
    status: candidate.shadowedBy
      ? `shadowed by ${candidate.shadowedBy.source}`
      : candidate.selected
        ? green('winner')
        : 'candidate',
  }
}

function validVersionRequest(value: string): boolean {
  return (
    value === 'latest' ||
    value === '*' ||
    REGISTRY_VERSION_PATTERN.test(value) ||
    /^[\^~]/.test(value) ||
    /^[0-9xX*]+\.[0-9xX*]+\.[0-9xX*]+$/.test(value)
  )
}

function safeThemeName(value: string): string {
  const name = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return name || 'theme'
}

function requireSection(value: string, input: string): RegistrySection {
  if (!isRegistrySection(value)) throw invalid(input)
  return value
}

function requireId(value: string, label: string, input: string): string {
  if (!REGISTRY_PRODUCT_ID_PATTERN.test(value)) {
    throw new Error(`invalid ${label} "${value}" in ${input}`)
  }
  return value
}

function invalid(input: string): Error {
  return new Error(
    `invalid install target "${input}". Use [<registry>/]<provider>/<section>/<product>[@<version>].`
  )
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
