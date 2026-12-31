import { detectAdapterTarget, isAdapterTarget, type AdapterTarget } from '@clara/adapter-artifact'
import { ADAPTER_KINDS, type AdapterKind } from '../adapters/registry.ts'
import {
  checkAdapterUpgrade,
  installAdapter,
  removeAdapter,
  upgradeAdapter,
  type AdapterUpgradeCheck,
  type InstallDeps,
  type UpgradeReport,
} from '../adapters/install.ts'
import { issueAdapterPairing, type PairingTransport } from '../adapters/pairing.ts'
import { disableAdapterLoginService } from '../adapters/login-service.ts'
import {
  adapterHasPairing,
  readAdapterRecords,
  type AdapterInstallRecord,
} from '../adapters/state.ts'
import { adapterDesired, readComposition, setAdapterIntent } from '../lifecycle/composition.ts'
import { resolvePaths } from '../paths.ts'
import { createRegistrySet } from '../registry/set.ts'
import { detectRole } from '../state/role.ts'
import { runRunnerStart } from './runner.ts'
import { requireHubClient } from '../hub/api.ts'
import { adapterInstallGuard, pairingGuard } from './role-guard.ts'
import { adapterIssuesFooter } from '../upgrades/footer.ts'
import { assertRegistrySelection } from '../upgrades/registry.ts'
import { confirmDowngrade, downgradeCommand } from '../upgrades/downgrade.ts'
import { dim, green, yellow } from '../ui/color.ts'
import { failure, formatBytes, muted, success, warn } from '../ui/index.ts'
import { startSpinner, type Spinner } from '../ui/spinner.ts'
import { renderTable } from '../ui/table.ts'
import {
  adapterInstallArgs,
  parseAdapterArgs,
  parseKindSpec,
  parseTransport,
  requireKind,
} from './adapter-args.ts'

/** `clara adapters install <kind>[@version] [--pair <code>] [--from <path>] [--no-start]`. */
export async function runAdapterInstall(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  const spec = requireKind(parsed.values[0], 'install')
  const json = parsed.flags.has('--json')
  const paths = resolvePaths()
  const pairCode = parsed.options.get('--pair')
  const from = parsed.options.get('--from')
  const container = parsed.options.get('--container')
  if (container && (from || parsed.flags.has('--reuse-pairing'))) {
    throw new Error('--container cannot be combined with --from or --reuse-pairing.')
  }
  const reuse =
    parsed.flags.has('--reuse-pairing') ||
    (Boolean(from) && !pairCode && adapterHasPairing(spec.kind, paths))
  const guard =
    pairCode || reuse || container ? undefined : adapterInstallGuard(detectRole(paths), spec.kind)
  if (guard) {
    console.error(guard)
    return 1
  }
  const spinner =
    json || !process.stdout.isTTY ? undefined : startSpinner(`Installing the ${spec.kind} adapter`)
  const transport = parseTransport(parsed.options.get('--transport'))
  const wsUrl = parsed.options.get('--ws-url')
  try {
    const requestedTarget = parsed.options.get('--target')
    if (requestedTarget && !isAdapterTarget(requestedTarget)) {
      throw new Error(
        `--target must be a platform target such as linux-x64, not ${requestedTarget}`
      )
    }
    const target: AdapterTarget | undefined = container
      ? undefined
      : ((requestedTarget as AdapterTarget | undefined) ?? detectAdapterTarget())
    const version = spec.version ?? parsed.options.get('--version')
    const code =
      pairCode ??
      (reuse || container ? undefined : await issueCode(spec.kind, transport, spinner, wsUrl))
    const record = await installAdapter(
      {
        kind: spec.kind,
        ...(version ? { version } : {}),
        ...(target ? { target } : {}),
        ...(code ? { pairCode: code } : {}),
        ...(reuse ? { reusePairing: true } : {}),
        ...(container ? { container } : {}),
        start: !parsed.flags.has('--no-start'),
        ...(from ? { from } : {}),
        ...(parsed.flags.has('--force') ? { force: true } : {}),
        ...(parsed.options.has('--registry')
          ? { registryId: parsed.options.get('--registry')! }
          : {}),
        installArgs: adapterInstallArgs(parsed),
      },
      installDeps(paths, spinner, json)
    )
    if (json) {
      console.log(JSON.stringify(record, null, 2))
      return 0
    }
    if (spinner) spinner.succeed(`Installed ${record.kind} ${record.version} (${record.platform})`)
    else console.log(success(`Installed ${record.kind} ${record.version} (${record.platform})`))
    printRecord(record)
    if (record.lastError) {
      console.log(warn(record.lastError))
      return 1
    }
    if (!parsed.flags.has('--no-start')) setAdapterIntent(paths, record.kind, true)
    await startSharedRunner(
      record.kind,
      paths,
      parsed.flags.has('--no-runner'),
      Boolean(record.container)
    )
    return 0
  } catch (cause) {
    if (!json) spinner?.fail(`The ${spec.kind} adapter did not install.`)
    throw cause
  }
}

/** `clara adapters upgrade [kind]` moves installed adapters to the latest release. */
export async function runAdapterUpgrade(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  const json = parsed.flags.has('--json')
  const allowDowngrade = parsed.flags.has('--allow-downgrade')
  const yes = parsed.flags.has('--yes')
  if (parsed.options.has('--registry')) {
    assertRegistrySelection(parsed.options.get('--registry'))
  }
  const paths = resolvePaths()
  const state = readAdapterRecords(paths)
  const requested = parsed.values.length
    ? parsed.values.map((value) => parseKindSpec(value).kind)
    : ADAPTER_KINDS.filter((kind) => state.adapters[kind])
  if (requested.length === 0) {
    if (json) console.log(JSON.stringify([], null, 2))
    else console.log('No adapters are installed. Run `clara adapters install <kind>` first.')
    return 0
  }

  const requestedTarget = parsed.options.get('--target')
  if (requestedTarget && !isAdapterTarget(requestedTarget)) {
    throw new Error(`--target must be a platform target such as linux-x64, not ${requestedTarget}`)
  }
  const registryId = parsed.options.get('--registry')
  if (allowDowngrade) {
    const preflightDeps = installDeps(paths, undefined, json)
    const downgrades: AdapterUpgradeCheck[] = []
    for (const kind of requested) {
      try {
        const check = await checkAdapterUpgrade(kind, preflightDeps, {
          ...(requestedTarget ? { target: requestedTarget as AdapterTarget } : {}),
          ...(registryId ? { registryId } : {}),
        })
        if (check.downgrade) downgrades.push(check)
      } catch {
        // The upgrade loop reports lookup errors in the normal report shape.
      }
    }
    if (downgrades.length > 0) {
      const decision = await confirmDowngrade({
        json,
        yes,
        explanation: downgrades.map(
          (check) =>
            `The ${check.kind} adapter will be downgraded from ${check.installed} to ` +
            `${check.latest ?? 'unknown'}${check.source ? ` (${check.source})` : ''}.`
        ),
        prompt:
          `Replace ${downgrades.length} adapter${downgrades.length === 1 ? '' : 's'} ` +
          'with an older version?',
      })
      if (!decision.confirmed) {
        if ('cancelled' in decision) {
          console.log(warn('Downgrade cancelled; nothing was changed.'))
          return 1
        }
        if (json) {
          console.log(
            JSON.stringify(
              {
                schemaVersion: 1,
                status: 'confirmation-required',
                error: decision.error,
                downgrades: downgrades.map((check) => ({
                  kind: check.kind,
                  installed: check.installed,
                  ...(check.latest !== undefined ? { latest: check.latest } : {}),
                  ...(check.source !== undefined ? { source: check.source } : {}),
                  ...(check.sourceUrl !== undefined ? { sourceUrl: check.sourceUrl } : {}),
                  downgrade: true,
                })),
              },
              null,
              2
            )
          )
        } else {
          console.error(failure(decision.error))
        }
        return 1
      }
    }
  }
  const spinner =
    json || !process.stdout.isTTY ? undefined : startSpinner('Checking adapter releases')
  const deps = installDeps(paths, spinner, json)
  const composition = readComposition(paths)
  const noStart = parsed.flags.has('--no-start')
  const reports: UpgradeReport[] = []
  for (const kind of requested) {
    spinner?.update(`Checking the ${kind} adapter release`)
    try {
      const report = await upgradeAdapter(kind, deps, {
        start: !noStart && adapterDesired(composition, kind),
        ...(requestedTarget ? { target: requestedTarget as AdapterTarget } : {}),
        ...(registryId ? { registryId } : {}),
        ...(allowDowngrade ? { allowDowngrade: true } : {}),
      })
      reports.push(report)
      if (report.changed) spinner?.update(`${kind} ${report.from} -> ${report.to}`)
    } catch (cause) {
      reports.push({ kind, changed: false, error: errorText(cause) })
    }
  }
  spinner?.stop()

  if (json) {
    console.log(JSON.stringify(reports, null, 2))
  } else {
    console.log(
      renderTable(reports, [
        { header: 'KIND', value: (row) => row.kind },
        { header: 'FROM', value: (row) => row.from ?? '-' },
        { header: 'TO', value: (row) => row.to ?? '-' },
        {
          header: 'STATUS',
          value: (row) =>
            row.error
              ? warn(row.error)
              : row.downgraded
                ? yellow('downgraded')
                : row.skipped
                  ? warn('skipped')
                  : row.changed
                    ? green('upgraded')
                    : row.reinstalled
                      ? green('reinstalled')
                      : dim('up to date'),
        },
      ])
    )
    for (const report of reports) {
      if (report.skipped) {
        console.log(
          warn(
            report.note ??
              `The ${report.kind} adapter has an older active registry candidate. ` +
                `Run \`${downgradeCommand(`clara adapters upgrade ${report.kind}`, registryId)}\` to replace it.`
          )
        )
      }
    }
    const footer = adapterIssuesFooter(reports, paths)
    if (footer) console.log(`\n${footer}`)
  }
  return reports.every((report) => !report.error) ? 0 : 1
}

/** `clara adapters remove <kind> [--purge]`. */
export async function runAdapterRemove(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  const spec = requireKind(parsed.values[0], 'remove')
  const paths = resolvePaths()
  const purge = parsed.flags.has('--purge')
  console.log(muted(`Removing the ${spec.kind} adapter${purge ? ' and its credentials' : ''}...`))
  const actions = await removeAdapter(spec.kind, installDeps(paths, undefined, true), { purge })
  setAdapterIntent(paths, spec.kind, false)
  for (const action of actions) console.log(success(action))
  return 0
}

/**
 * `clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker]
 * [--ws-url <url>] [--install] [--json]` or `--cancel <pairing-id>`.
 */
export async function runPairAdapter(args: readonly string[]): Promise<number> {
  const parsed = parseAdapterArgs(args)
  const paths = resolvePaths()
  const guard = pairingGuard(detectRole(paths), 'adapter')
  if (guard) {
    console.error(guard)
    return 1
  }
  const json = parsed.flags.has('--json')
  const cancel = parsed.options.get('--cancel')
  if (cancel !== undefined) {
    if (parsed.values.length > 0) {
      throw new Error('clara adapters pair --cancel does not accept a target')
    }
    if (
      parsed.options.has('--harness') ||
      parsed.options.has('--transport') ||
      parsed.options.has('--ws-url') ||
      parsed.flags.has('--install')
    ) {
      throw new Error(
        '--cancel cannot be combined with --harness, --transport, --ws-url, or --install'
      )
    }
    const { client } = requireHubClient()
    const result = await client.harness.pairing.cancel({ id: cancel })
    if (json) console.log(JSON.stringify(result, null, 2))
    else console.log(`Cancelled adapter pairing ${cancel}.`)
    return 0
  }
  if (parsed.values.length > 1) {
    throw new Error('clara adapters pair accepts one <kind>')
  }
  const harness = parsed.options.get('--harness')
  if (harness !== undefined && parsed.values[0] !== undefined && parsed.values[0] !== harness) {
    throw new Error(`conflicting adapter kind: ${parsed.values[0]} (--harness ${harness})`)
  }
  const kind = requireKind(harness ?? parsed.values[0], 'pair')
  const transport = parseTransport(parsed.options.get('--transport'))
  const spinner =
    json || !process.stdout.isTTY ? undefined : startSpinner(`Issuing a ${kind.kind} pairing code`)
  const pairing = await issueAdapterPairing(kind.kind, transport, {
    ...(parsed.options.get('--ws-url') ? { wsUrl: parsed.options.get('--ws-url')! } : {}),
  })
  spinner?.succeed(`Pairing code ready (expires ${pairing.expiresAt})`)

  if (json) {
    if (!parsed.flags.has('--install')) console.log(JSON.stringify(pairing, null, 2))
  } else {
    console.log('')
    console.log(`  ${pairing.code}`)
    console.log('')
    console.log(`Install and pair on this machine:`)
    console.log(`  clara adapters install ${kind.kind} --pair ${pairing.code}`)
    console.log('')
    console.log('Or run the downloaded adapter directly on another machine:')
    console.log(`  clara-adapter-${kind.kind} install --pair ${pairing.code}`)
  }

  if (!parsed.flags.has('--install')) return 0
  const installSpinner =
    json || !process.stdout.isTTY ? undefined : startSpinner(`Installing the ${kind.kind} adapter`)
  const record = await installAdapter(
    {
      kind: kind.kind,
      pairCode: pairing.code,
      start: true,
      ...(kind.version ? { version: kind.version } : {}),
    },
    installDeps(paths, installSpinner, json)
  )
  if (json) console.log(JSON.stringify(record, null, 2))
  else {
    if (installSpinner) installSpinner.succeed(`Installed ${record.kind} ${record.version}`)
    else console.log(success(`Installed ${record.kind} ${record.version}`))
    printRecord(record)
    await startSharedRunner(
      record.kind,
      paths,
      parsed.flags.has('--no-runner'),
      Boolean(record.container)
    )
  }
  if (!record.lastError) setAdapterIntent(paths, record.kind, true)
  return 0
}

async function issueCode(
  kind: AdapterKind,
  transport: PairingTransport,
  spinner: Spinner | undefined,
  wsUrl?: string
): Promise<string> {
  spinner?.update(`Issuing a ${kind} pairing code`)
  const pairing = await issueAdapterPairing(kind, transport, {
    ...(wsUrl ? { wsUrl } : {}),
  })
  return pairing.code
}

function installDeps(
  paths: ReturnType<typeof resolvePaths>,
  spinner: Spinner | undefined,
  json: boolean
): InstallDeps {
  return {
    registry: createRegistrySet(),
    paths,
    captureOutput: true,
    disableLoginService: disableAdapterLoginService,
    ...(json
      ? {}
      : {
          onProgress: (received: number, total: number | undefined) =>
            spinner?.update(
              `Downloading the adapter ${formatBytes(received)}${total ? ` / ${formatBytes(total)}` : ''}`
            ),
          log: (message: string) => spinner?.update(message),
          onPhase: () => spinner?.stop(),
        }),
  }
}

function printRecord(record: AdapterInstallRecord): void {
  console.log(`  version:   ${record.version}`)
  console.log(`  platform:  ${record.platform}`)
  if (record.container) {
    console.log(`  container: ${record.container.name}`)
    console.log(`  entry:     ${record.container.entry.join(' ')}`)
  } else {
    console.log(`  path:      ${record.path}`)
    console.log(`  entry:     ${record.entry ?? 'native binary'}`)
  }
  console.log(`  paired:    ${record.pairedAt ? 'yes' : 'no'}`)
}

/**
 * The downloaded adapter cannot ship the shared runner command. On the hub
 * host, start the runner through Clara so script steps have an executor.
 */
async function startSharedRunner(
  kind: string,
  paths: ReturnType<typeof resolvePaths>,
  noRunner: boolean,
  container: boolean
): Promise<void> {
  if (container || kind !== 'opencode' || noRunner || detectRole(paths) !== 'hub') return
  console.log('')
  try {
    const code = await runRunnerStart([])
    if (code === 0) return
  } catch (cause) {
    console.log(
      warn(`The adapter is installed, but the shared runner did not start: ${errorText(cause)}`)
    )
  }
  console.log(dim('Start it with `clara runners start` when the engine is running.'))
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
