import { applyLocalArchive, defaultBinDir, rollback } from '@clara/release'
import { red, dim, green } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { renderTable } from '../ui/table.ts'
import { liveState } from '../service/lifecycle.ts'
import { restartInstalledStack, withRestartFailureDetail } from '../service/restart.ts'
import { refreshLoginService } from '../service/login-service.ts'
import { applyAdapterEntry, applyCoreEntry, applyInterfaceEntry } from '../upgrades/apply.ts'
import {
  collectUpgradePlan,
  checkInterfaceUpgrade,
  interfaceInstalledVersion,
} from '../upgrades/plan.ts'
import { adapterIssuesFooter } from '../upgrades/footer.ts'
import { assertRegistrySelection, errorText } from '../upgrades/registry.ts'
import {
  checkReport,
  componentLabel,
  publicCheck,
  type UpgradeEntry,
  type UpgradeReport,
} from '../upgrades/types.ts'
import type { AdapterKind } from '../adapters/registry.ts'
import type { InterfaceKind } from '../release/interfaces.ts'
import { resolvePaths, type ClaraPaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import { createRegistrySet } from '../registry/set.ts'
import { overrideSource } from './registry-override.ts'
import { parseFlags, type Flags } from './flags.ts'
import { isCompiled } from '../self.ts'

const UPGRADE_USAGE = 'clara upgrade [--registry <id>] [--json] [--no-restart]'
const INTERFACE_USAGE: Record<InterfaceKind, string> = {
  desktop: 'clara interfaces desktop upgrade [--registry <id>] [--base-url <url>] [--json]',
  tui: 'clara interfaces tui upgrade [--registry <id>] [--base-url <url>] [--json]',
}

/** `clara update` checks installed core, interfaces, and adapters without installing. */
export async function runUpdateCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  if (parsed.positionals.length > 0)
    throw new Error('usage: clara update [--registry <id>] [--json]')
  movedUpdateFlag(parsed)
  rejectUnsupported(parsed, ['check', 'json'], ['registry'])
  const json = parsed.flags.has('json')
  const registryId = parsed.options.get('registry')
  const paths = resolvePaths()
  let plan
  try {
    plan = await collectUpgradePlan({
      paths,
      ...(registryId ? { registryId } : {}),
    })
  } catch (cause) {
    if (json) {
      console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
    } else {
      console.error(failure(errorText(cause)))
    }
    return 1
  }

  const report = checkReport(plan.entries)
  const errors = plan.entries.filter((entry) => entry.error)
  if (json) {
    console.log(JSON.stringify(report, null, 2))
    return errors.length > 0 ? 1 : 0
  }

  const upgradable = plan.entries.filter((entry) => entry.available)
  if (upgradable.length > 0) {
    console.log(
      renderTable(upgradable, [
        { header: 'COMPONENT', value: (row) => componentLabel(row) },
        { header: 'INSTALLED', value: (row) => row.installed },
        { header: 'LATEST', value: (row) => row.latest ?? '-' },
        { header: 'SOURCE', value: (row) => row.source ?? '-' },
      ])
    )
  }
  for (const entry of plan.entries) {
    if (entry.note && !entry.error) console.log(warn(`${componentLabel(entry)}: ${entry.note}`))
  }
  for (const entry of errors) console.error(failure(`${componentLabel(entry)}: ${entry.error}`))
  if (upgradable.length === 0 && errors.length === 0) {
    console.log(success('All up to date.'))
  } else if (upgradable.length > 0) {
    const suffix = registryId ? ` --registry ${registryId}` : ''
    console.log(
      `${upgradable.length} upgrade${upgradable.length === 1 ? '' : 's'} available. Run \`clara upgrade${suffix}\`.`
    )
  }
  return errors.length > 0 ? 1 : 0
}

/** Reject the install flags that moved to `clara upgrade`. */
function movedUpdateFlag(parsed: Flags): void {
  const moved: string[] = []
  if (parsed.flags.has('rollback')) moved.push('--rollback')
  if (parsed.options.has('file') || parsed.flags.has('file')) moved.push('--file')
  if (parsed.options.has('version')) moved.push('--version')
  if (parsed.flags.has('no-restart')) moved.push('--no-restart')
  if (moved.length > 0) {
    throw new Error(
      `\`clara update\` only checks for updates; move ${moved.join(', ')} to \`clara upgrade\`.`
    )
  }
}

/** `clara upgrade` installs every newer core, interface, and adapter release. */
export async function runUpgradeCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  if (parsed.positionals.length > 0) throw new Error(`usage: ${UPGRADE_USAGE}`)
  if (parsed.flags.has('check')) {
    throw new Error('`clara upgrade --check` was removed; run `clara update` to check.')
  }
  rejectUnsupported(
    parsed,
    ['json', 'no-restart', 'rollback', 'force'],
    ['registry', 'file', 'version']
  )
  const json = parsed.flags.has('json')
  const noRestart = parsed.flags.has('no-restart')
  const force = parsed.flags.has('force')
  const rollbackMode = parsed.flags.has('rollback')
  const file = parsed.options.get('file')
  const version = parsed.options.get('version')
  const registryId = parsed.options.get('registry')
  if (rollbackMode && (file !== undefined || version !== undefined || registryId !== undefined)) {
    throw new Error('--rollback cannot be combined with --file, --version, or --registry.')
  }
  if (file !== undefined && registryId !== undefined) {
    throw new Error('--file cannot be combined with --registry.')
  }
  if (file !== undefined && version === undefined) throw new Error('--file needs --version.')
  if (file === undefined && version !== undefined) throw new Error('--version needs --file.')

  const paths = resolvePaths()
  const ports = resolvePorts()
  if (rollbackMode) {
    try {
      const result = rollback(paths)
      const restarted = await finishCoreMaintenance({
        paths,
        ports,
        binary: result.binary,
        noRestart,
        json,
      })
      if (json) {
        console.log(
          JSON.stringify(
            { schemaVersion: 1, action: 'rollback', version: result.version, restarted },
            null,
            2
          )
        )
      } else {
        console.log(success(`Rolled back to ${result.version}.`))
      }
      return 0
    } catch (cause) {
      if (json) console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
      else console.error(failure(errorText(cause)))
      return 1
    }
  }
  if (file !== undefined && version !== undefined) {
    try {
      const result = await applyLocalArchive({ paths, archive: file, version })
      const restarted = await finishCoreMaintenance({
        paths,
        ports,
        binary: result.binary,
        noRestart,
        json,
      })
      if (json) {
        console.log(
          JSON.stringify({ schemaVersion: 1, action: 'file', ...result, restarted }, null, 2)
        )
      } else {
        console.log(success(`Installed Clara ${result.version} -> ${result.binary}`))
      }
      return 0
    } catch (cause) {
      if (json) console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
      else console.error(failure(errorText(cause)))
      return 1
    }
  }

  let plan
  try {
    plan = await collectUpgradePlan({
      paths,
      ...(registryId ? { registryId } : {}),
    })
  } catch (cause) {
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
    else console.error(failure(errorText(cause)))
    return 1
  }

  const noJson = !json
  const wasRunning = Boolean(liveState(paths))
  const reports: UpgradeReport[] = []
  let failed = false
  for (const entry of plan.entries) {
    if (!entry.available) {
      if (entry.error) {
        reports.push({ ...publicCheck(entry), status: 'failed' })
        failed = true
      } else if (entry.note) {
        reports.push({ ...publicCheck(entry), status: 'skipped' })
      } else {
        reports.push({ ...publicCheck(entry), status: 'up-to-date' })
      }
      continue
    }
    try {
      reports.push(
        await applyEntry(entry, { paths, ports, wasRunning, noRestart, force, plan, noJson })
      )
    } catch (cause) {
      reports.push({
        ...publicCheck(entry),
        status: 'failed',
        from: entry.installed,
        ...(entry.latest ? { to: entry.latest } : {}),
        error: errorText(cause),
      })
      failed = true
    }
  }

  if (json) {
    console.log(
      JSON.stringify(
        {
          schemaVersion: 1,
          allUpToDate: reports.every((report) => report.status === 'up-to-date'),
          reports,
        },
        null,
        2
      )
    )
    return failed ? 1 : 0
  }

  const attempted = reports.some(
    (report) =>
      report.status === 'upgraded' || report.status === 'failed' || report.status === 'skipped'
  )
  for (const report of reports) {
    if (report.note && report.status === 'skipped') {
      console.log(warn(`${componentLabel(report)}: ${report.note}`))
    }
  }
  if (!attempted) {
    console.log(success('All up to date.'))
  } else {
    console.log(
      renderTable(reports, [
        { header: 'COMPONENT', value: (row) => componentLabel(row) },
        { header: 'FROM', value: (row) => row.from ?? row.installed ?? '-' },
        { header: 'TO', value: (row) => row.to ?? row.latest ?? '-' },
        {
          header: 'STATUS',
          value: (row) => {
            if (row.status === 'upgraded') return green('upgraded')
            if (row.status === 'skipped') return warn('skipped')
            if (row.status === 'failed') return row.error ? red(row.error) : red('failed')
            return dim('up to date')
          },
        },
      ])
    )
    const missing = reports.filter((report) => report.status === 'failed' && !report.error)
    for (const report of reports) {
      if (report.status === 'failed' && report.error) {
        console.error(failure(`${componentLabel(report)}: ${report.error}`))
      }
    }
    if (missing.length > 0) {
      console.error(failure(`${missing.length} component(s) had a failed update check.`))
    }
    const footer = adapterIssuesFooter(
      reports
        .filter((report) => report.kind === 'adapter')
        .map((report) => ({ ...report, kind: report.name as AdapterKind })),
      paths
    )
    if (footer) console.log(`\n${footer}`)
  }
  return failed ? 1 : 0
}

function rejectUnsupported(
  parsed: Flags,
  allowedFlags: readonly string[],
  allowedOptions: readonly string[]
): void {
  for (const flag of parsed.flags) {
    if (!allowedFlags.includes(flag)) throw new Error(`unknown option: --${flag}`)
  }
  for (const option of parsed.options.keys()) {
    if (!allowedOptions.includes(option)) throw new Error(`unknown option: --${option}`)
  }
}

async function applyEntry(
  entry: UpgradeEntry,
  context: {
    paths: ClaraPaths
    ports: ReturnType<typeof resolvePorts>
    wasRunning: boolean
    noRestart: boolean
    force: boolean
    plan: Awaited<ReturnType<typeof collectUpgradePlan>>
    noJson: boolean
  }
): Promise<UpgradeReport> {
  if (entry.kind === 'core') {
    if (!isCompiled() && !context.force) {
      throw new Error(
        'This checkout is not a packaged install. Use the packaged command or pass --force to upgrade core anyway.'
      )
    }
    const spinner = context.noJson
      ? startSpinner(`Downloading Clara ${entry.latest ?? ''}`.trim())
      : undefined
    try {
      const result = await applyCoreEntry(entry, {
        paths: context.paths,
        ports: context.ports,
        wasRunning: context.wasRunning,
        noRestart: context.noRestart,
        quiet: !context.noJson,
        ...(context.noJson ? {} : { onWarning: (message: string) => console.error(warn(message)) }),
        ...(spinner
          ? {
              onProgress: (received: number, total: number) => {
                if (total > 0) {
                  const percent = Math.round((received / total) * 100)
                  spinner.update(`Downloading Clara ${entry.latest ?? ''} (${percent}%)`)
                }
              },
            }
          : {}),
      })
      spinner?.succeed(`Installed Clara ${result.result.version}.`)
      return result.report
    } catch (cause) {
      spinner?.fail(`Clara did not upgrade: ${errorText(cause)}`)
      throw cause
    }
  }
  if (entry.kind === 'interface') {
    const label = entry.name === 'desktop' ? 'Clara Desktop' : 'Clara Terminal'
    const spinner = context.noJson
      ? startSpinner(`Upgrading ${label} ${entry.installed} -> ${entry.latest ?? ''}`.trim())
      : undefined
    try {
      const result = await applyInterfaceEntry(entry, {
        paths: context.paths,
        binDir: defaultBinDir(),
        ...(spinner
          ? {
              onProgress: (received: number, total: number) => {
                if (total > 0) {
                  const percent = Math.round((received / total) * 100)
                  spinner.update(`Downloading ${label} ${entry.latest ?? ''} (${percent}%)`)
                }
              },
              log: (line: string) => spinner.update(line),
            }
          : {}),
      })
      spinner?.succeed(`Upgraded ${label} to ${result.version}.`)
      return result.report
    } catch (cause) {
      spinner?.fail(`${label} did not upgrade: ${errorText(cause)}`)
      throw cause
    }
  }
  const spinner = context.noJson ? startSpinner(`Upgrading the ${entry.name} adapter`) : undefined
  try {
    const report = await applyAdapterEntry(entry, {
      paths: context.paths,
      registry: context.plan.set,
      ...(spinner
        ? {
            onProgress: (received: number, total?: number) =>
              spinner.update(
                `Downloading the ${entry.name} adapter ${received}${total ? ` / ${total}` : ''}`
              ),
            log: (message: string) => spinner.update(message),
            onPhase: () => spinner.stop(),
          }
        : {}),
    })
    spinner?.succeed(`Upgraded the ${entry.name} adapter to ${report.to ?? entry.latest}.`)
    return report
  } catch (cause) {
    spinner?.fail(`The ${entry.name} adapter did not upgrade: ${errorText(cause)}`)
    throw cause
  }
}

async function finishCoreMaintenance(options: {
  paths: ClaraPaths
  ports: ReturnType<typeof resolvePorts>
  binary: string
  noRestart: boolean
  json: boolean
}): Promise<boolean> {
  const restart = Boolean(liveState(options.paths)) && !options.noRestart
  if (options.json) {
    refreshLoginService(options.paths, options.binary, restart, () => {})
  } else {
    refreshLoginService(options.paths, options.binary, restart)
  }
  if (!restart) return false
  const outcome = await restartInstalledStack({
    paths: options.paths,
    ports: options.ports,
    binary: options.binary,
    ...(options.json ? { log: () => {}, error: () => {} } : {}),
  })
  if (outcome.code !== 0) {
    throw new Error(
      withRestartFailureDetail(
        'The stack did not restart after the core install.',
        outcome.failures
      )
    )
  }
  return true
}

/** `clara interfaces desktop|tui upgrade`. */
export async function runInterfaceUpgrade(kind: InterfaceKind, parsed: Flags): Promise<number> {
  if (parsed.positionals.length !== 1 || parsed.positionals[0] !== 'upgrade') {
    throw new Error(`usage: ${INTERFACE_USAGE[kind]}`)
  }
  if (parsed.options.has('version')) {
    throw new Error(
      'upgrade installs the latest published version; use install --version to pin one.'
    )
  }
  rejectUnsupported(parsed, ['json'], ['registry', 'base-url', 'bin-dir'])
  const json = parsed.flags.has('json')
  const registryId = parsed.options.get('registry')
  const baseUrl = parsed.options.get('base-url')
  const label = kind === 'desktop' ? 'Clara Desktop' : 'Clara Terminal'
  const paths = resolvePaths()
  const install =
    kind === 'desktop' ? 'clara interfaces desktop install' : 'clara interfaces tui install'
  const installed = interfaceInstalledVersion(kind, paths)
  if (installed === undefined) {
    const message = `${label} is not installed. Run \`${install}\`.`
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: message }, null, 2))
    else console.error(failure(message))
    return 1
  }
  let entry
  try {
    if (baseUrl && registryId) throw new Error('--base-url and --registry cannot be combined.')
    assertRegistrySelection(registryId)
    const set = baseUrl
      ? createRegistrySet({ sources: [overrideSource(baseUrl)] })
      : createRegistrySet()
    entry = await checkInterfaceUpgrade(kind, {
      paths,
      set,
      ...(registryId ? { registryId } : {}),
      ...(baseUrl ? { baseUrl } : {}),
    })
  } catch (cause) {
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
    else console.error(failure(errorText(cause)))
    return 1
  }
  if (entry.error) {
    if (json) console.log(JSON.stringify({ schemaVersion: 1, ...publicCheck(entry) }, null, 2))
    else console.error(failure(`${label}: ${entry.error}`))
    return 1
  }
  if (!entry.available) {
    if (json) {
      console.log(
        JSON.stringify({ schemaVersion: 1, ...publicCheck(entry), status: 'up-to-date' }, null, 2)
      )
    } else {
      console.log(success(`${label} ${entry.installed} is up to date.`))
    }
    return 0
  }
  const spinner = json
    ? undefined
    : startSpinner(`Upgrading ${label} ${entry.installed} -> ${entry.latest}`)
  try {
    const result = await applyInterfaceEntry(entry, {
      paths,
      binDir: parsed.options.get('bin-dir') ?? defaultBinDir(),
      ...(spinner
        ? {
            onProgress: (received: number, total: number) => {
              if (total > 0) {
                const percent = Math.round((received / total) * 100)
                spinner.update(`Downloading ${label} ${entry.latest} (${percent}%)`)
              }
            },
            log: (line: string) => spinner.update(line),
          }
        : {}),
    })
    if (json) {
      console.log(
        JSON.stringify({ schemaVersion: 1, ...result.report, path: result.path }, null, 2)
      )
    } else {
      spinner?.succeed(`Upgraded ${label} to ${result.version}.`)
      console.log(dim(`  ${result.path}`))
    }
    return 0
  } catch (cause) {
    if (json) console.log(JSON.stringify({ schemaVersion: 1, error: errorText(cause) }, null, 2))
    else spinner?.fail(`${label} did not upgrade: ${errorText(cause)}`)
    return 1
  }
}
