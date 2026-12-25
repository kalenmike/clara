import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import {
  REINSTALL_GRANT_MESSAGE,
  adapterLogSize,
  adapterVersion,
  argValue,
  describeError,
  describePairing,
  describeService,
  enrollAdapter,
  enrollmentFailure,
  foregroundCommand,
  hasFlag,
  installAdapterService,
  isLocalHubUrl,
  removeAdapterService,
  removeState,
  resolveInstallPairing,
  selfEntry,
  startAdapterProcess,
  waitForAdapterAuthentication,
  writeEngineConfig,
} from '@clara/adapter-runtime'
import {
  adapterConfigPath,
  adapterLogPath,
  loadIdentity,
  openCodePaths,
  readConfig,
  removeConfig,
  removeIdentity,
  writeConfig,
  type AdapterConfig,
  type OpenCodeConfig,
} from './config.ts'
import { installOpenCode as installOpenCodeBinding, uninstallOpenCode } from './binding.ts'
import { discoverOpenCode, readOpenCodeVersion } from './discover.ts'
import { OpenCodeGateway } from './opencode.ts'
import { openCodeVersionWarning } from './version.ts'
import { mcpEntryPath, openCodeAdapterDaemonEntry } from './package-paths.ts'

const ADAPTER_VERSION = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')

const CAPABILITIES = {
  projects: { list: true, update: true },
  threads: { list: true, create: true, update: true, delete: true, fork: true, retract: true },
  messages: true,
  todos: true,
  forms: true,
  inbox: true,
  permissions: true,
  catalog: {
    agents: true,
    models: true,
    providers: true,
    commands: true,
    skills: true,
    references: true,
  },
  files: { find: true, list: true, read: true, artifacts: true },
  directories: { list: true, create: true },
  vcs: true,
  git: true,
  events: true,
  maintenance: { update: true },
}

export type InstallOptions = {
  pair?: string
  /** Reuse the saved connection and skip enrollment. */
  reusePairing?: boolean
  opencodeUrl?: string
  opencodeUsername?: string
  opencodePassword?: string
  opencodePath?: string
  noService?: boolean
  noBinding?: boolean
  mcp?: boolean
  dryRun?: boolean
  force?: boolean
  entry?: string
  url?: string
}

export type InstallResult = {
  actions: string[]
  warnings: string[]
  summary: string[]
  configPath: string
  foregroundCommand: string
}

export function parseInstallOptions(args: string[]): InstallOptions {
  return {
    ...(argValue(args, '--pair') ? { pair: argValue(args, '--pair') } : {}),
    ...(hasFlag(args, '--reuse-pairing') ? { reusePairing: true } : {}),
    ...(argValue(args, '--opencode-url') ? { opencodeUrl: argValue(args, '--opencode-url') } : {}),
    ...(argValue(args, '--opencode-username')
      ? { opencodeUsername: argValue(args, '--opencode-username') }
      : {}),
    ...(argValue(args, '--opencode-password')
      ? { opencodePassword: argValue(args, '--opencode-password') }
      : {}),
    ...(argValue(args, '--opencode-path')
      ? { opencodePath: argValue(args, '--opencode-path') }
      : {}),
    noService: hasFlag(args, '--no-service'),
    noBinding: hasFlag(args, '--no-binding'),
    mcp: hasFlag(args, '--mcp'),
    dryRun: hasFlag(args, '--dry-run'),
    force: hasFlag(args, '--force'),
    ...(argValue(args, '--url') ? { url: argValue(args, '--url') } : {}),
  }
}

const POLICY_PLUGIN_ID = 'clara-policy'

type PolicyPluginState =
  { status: 'active' } | { status: 'missing' | 'unavailable' } | { status: 'failed'; error: string }

/**
 * The binding writes the plugin directory into the OpenCode config, which
 * makes a running server rescan plugins without a restart. Poll briefly so an
 * install reports whether the Clara tools are actually available.
 */
async function waitForPolicyPlugin(timeoutMs = 5_000): Promise<PolicyPluginState> {
  const connection = readConfig()?.opencode
  if (!connection?.url) return { status: 'unavailable' }
  const gateway = new OpenCodeGateway({
    url: connection.url,
    username: connection.username || 'opencode',
    ...(connection.password ? { password: connection.password } : {}),
  })
  const probe = await gateway.probe(1_500)
  if (!probe.ok) return { status: 'unavailable' }
  const deadline = Date.now() + timeoutMs
  let reachable = false
  while (true) {
    try {
      const listed = await gateway.client.plugin.list(undefined, {
        signal: AbortSignal.timeout(2_000),
      })
      reachable = true
      const plugin = listed.data.find((entry) => entry.id === POLICY_PLUGIN_ID)
      if (plugin?.state.status === 'active') return { status: 'active' }
      if (plugin?.state.status === 'failed') {
        return { status: 'failed', error: plugin.state.error }
      }
    } catch {
      // OpenCode may be stopped, or still rebuilding after the config change.
    }
    if (Date.now() >= deadline) return { status: reachable ? 'missing' : 'unavailable' }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
}

/** Install the hub-facing daemon, the OpenCode binding, and the shared runner. */
export async function installOpenCode(options: InstallOptions): Promise<InstallResult> {
  const actions: string[] = []
  const warnings: string[] = []
  const summary: string[] = []
  const url = (
    options.url ??
    process.env.CLARA_ENGINE_URL?.trim() ??
    process.env.CLARA_ORCHESTRATION_URL?.trim() ??
    'http://127.0.0.1:8789'
  ).replace(/\/$/, '')
  // A panel install lets the adapter runtime publish engine.json after it
  // authenticates. An explicit --url is the CI/direct escape hatch, so persist
  // it for the plugin, runner, and MCP bridge.
  if (!options.dryRun && options.url) {
    writeEngineConfig({ enabled: true, mode: 'direct', url })
  }

  const daemon = await installOpenCodeAdapter(options)
  actions.push(...daemon.actions)
  warnings.push(...daemon.warnings)
  summary.push(...daemon.summary)

  if (!options.noBinding) {
    const mcpEntry =
      options.mcp && !options.dryRun
        ? { command: [process.execPath, mcpEntryPath()], url }
        : undefined
    const binding = installOpenCodeBinding({
      force: options.force ?? false,
      mcp: options.mcp ?? false,
      url,
      ...(mcpEntry ? { mcpEntry } : {}),
      dryRun: options.dryRun,
    })
    actions.push(...binding.actions)
    warnings.push(...binding.warnings)
    summary.push('Installed the Clara plugin and agent')
    if (!options.dryRun) {
      const state = await waitForPolicyPlugin()
      if (state.status === 'active') {
        actions.push('OpenCode loaded the Clara policy plugin')
        summary.push('OpenCode loaded the Clara policy plugin')
      } else if (state.status === 'failed') {
        warnings.push(`OpenCode failed to load the Clara policy plugin: ${state.error}`)
      } else if (state.status === 'missing') {
        warnings.push(
          'OpenCode has not loaded the Clara policy plugin; restart OpenCode to load the Clara tools.'
        )
      }
    }
  } else {
    actions.push('skip the OpenCode binding (--no-binding)')
  }

  return {
    actions,
    warnings,
    summary,
    configPath: adapterConfigPath(),
    foregroundCommand: daemon.foregroundCommand,
  }
}

/** Install the hub-facing adapter daemon and pair it in one command. */
export async function installOpenCodeAdapter(options: InstallOptions): Promise<InstallResult> {
  const pairing = await resolveInstallPairing({
    name: 'opencode',
    label: 'OpenCode',
    paths: openCodePaths(),
    ...(options.pair ? { pair: options.pair } : {}),
    ...(options.reusePairing ? { reuse: true } : {}),
  })
  const discovery = await discoverOpenCode({
    ...(options.opencodeUrl ? { url: options.opencodeUrl } : {}),
    ...(options.opencodeUsername ? { username: options.opencodeUsername } : {}),
    ...(options.opencodePassword ? { password: options.opencodePassword } : {}),
    ...(options.opencodePath ? { opencodePath: options.opencodePath } : {}),
  })
  const saved = options.reusePairing ? readConfig()?.opencode : undefined
  const openCode =
    discovery && saved
      ? { ...saved, ...discovery }
      : (discovery ?? saved ?? (await promptOpenCode()))
  const identity = loadIdentity()
  const warnings: string[] = []
  const actions: string[] = []
  const summary: string[] = []
  let probeVersion: string | undefined
  if (openCode.url) {
    const probe = await new OpenCodeGateway({
      url: openCode.url,
      username: openCode.username || 'opencode',
      ...(openCode.password ? { password: openCode.password } : {}),
    }).probe(3_000)
    probeVersion = probe.version
    actions.push(`use OpenCode ${openCode.url}`)
    if (probe.ok) {
      summary.push(
        probe.version
          ? `Found OpenCode ${probe.version} at ${openCode.url}`
          : `Found OpenCode at ${openCode.url}`
      )
    } else {
      const reason = probe.message ? `${probe.code}: ${probe.message}` : probe.code
      warnings.push(`OpenCode server ${openCode.url} is unreachable (${reason}).`)
      if (openCode.opencodePath) {
        warnings.push(
          `The adapter will fall back to the local OpenCode binary ${openCode.opencodePath} when the server stays unreachable.`
        )
        actions.push(
          `fall back to local OpenCode ${openCode.opencodePath} when ${openCode.url} is unreachable`
        )
        probeVersion = readOpenCodeVersion(openCode.opencodePath)
      }
      summary.push(`OpenCode server ${openCode.url} was not reachable`)
    }
  } else {
    const binary = openCode.opencodePath
    if (!binary) {
      throw new Error(
        'OpenCode is not configured. Pass --opencode-url <url> or --opencode-path <path>.'
      )
    }
    probeVersion = readOpenCodeVersion(binary)
    actions.push(`run OpenCode from ${binary}`)
    summary.push(
      probeVersion
        ? `Found OpenCode ${probeVersion} at ${binary} (managed local server)`
        : `Found OpenCode at ${binary} (managed local server)`
    )
  }
  const versionWarning = openCodeVersionWarning(probeVersion)
  if (versionWarning) warnings.push(versionWarning)

  const entry = options.entry ?? openCodeAdapterDaemonEntry()
  const commands = foregroundCommand(entry)

  const config: AdapterConfig = {
    ...identity,
    wsUrl: pairing.wsUrl,
    // A fresh install starts with the enrollment grant and is replaced by the
    // adapter grant below. A reinstall keeps the long-lived stored grant.
    grant: pairing.grant ?? '',
    opencode: openCode,
    label: 'OpenCode',
  }

  // Persist before enrollment. If the hub enrolls the adapter but the response
  // is lost, the saved credential can still reconnect on `adapter start`.
  if (!options.dryRun) {
    writeConfig(config)
    actions.push(`write adapter config ${adapterConfigPath()}`)
  }

  const enroll = pairing.enroll
  let connection: string | undefined
  let deviceGrant: string | undefined
  if (enroll) {
    try {
      if (options.dryRun) {
        connection = '(dry run)'
      } else {
        const result = await enrollAdapter({
          wsUrl: pairing.wsUrl,
          ...(pairing.grant ? { grant: pairing.grant } : {}),
          enrollId: enroll.enrollId,
          enrollToken: enroll.enrollToken,
          harnessId: identity.harnessId,
          kind: 'opencode',
          label: 'OpenCode',
          adapterId: identity.adapterId,
          key: identity.key,
          adapterVersion: ADAPTER_VERSION,
          ...(probeVersion ? { harnessVersion: probeVersion } : {}),
          capabilities: CAPABILITIES,
        })
        connection = result.connectionId
        deviceGrant = result.relayGrant?.grant
      }
    } catch (cause) {
      if (options.dryRun) throw new Error(describeError(cause), { cause })
      warnings.push(describeError(cause))
      actions.push(`pair adapter ${identity.harnessId} (enrollment response missing)`)
      const failure = enrollmentFailure({
        name: 'opencode',
        label: 'OpenCode',
        entry,
        wsUrl: pairing.wsUrl,
        configPath: adapterConfigPath(),
        logPath: adapterLogPath(),
        cause,
      })
      if (options.noService) throw failure
      const paths = openCodePaths()
      const offset = adapterLogSize(paths)
      const started = startAdapterProcess({
        name: 'opencode',
        label: 'OpenCode',
        entry,
        paths,
      })
      actions.push(...started.actions)
      if (await waitForAdapterAuthentication(paths, offset)) {
        warnings.push(
          'The enrollment response was lost, but the adapter connected with the saved credential.'
        )
        const serviceLine = describeService(started)
        if (serviceLine) summary.push(serviceLine)
        return {
          actions,
          warnings,
          summary,
          configPath: adapterConfigPath(),
          foregroundCommand: commands,
        }
      }
      throw failure
    }
  }
  // The one-time enrollment grant cannot authenticate an adapter connection.
  // Persist the adapter grant before the service starts and reconnects.
  if (!options.dryRun && enroll) {
    if (deviceGrant) {
      writeConfig({ ...config, grant: deviceGrant })
      actions.push('store the adapter relay grant')
    } else if (!isLocalHubUrl(pairing.wsUrl)) {
      throw new Error(REINSTALL_GRANT_MESSAGE)
    }
  }
  if (pairing.reused) {
    actions.push(`reuse the existing pairing for ${identity.harnessId}`)
    summary.push(describePairing(true))
  } else if (connection) {
    actions.push(`pair adapter ${identity.harnessId} as connection ${connection}`)
    summary.push(describePairing(false))
  }

  if (options.noService) {
    actions.push(`run the adapter in the foreground: ${commands}`)
    summary.push(`Run it in the foreground: ${commands}`)
  } else if (options.dryRun) {
    actions.push(`install user service or start background adapter for ${entry}`)
    summary.push('Install the background service')
  } else {
    const paths = openCodePaths()
    const service = installAdapterService({
      name: 'opencode',
      label: 'OpenCode',
      entry,
      paths,
    })
    actions.push(...service.actions)
    if (service.warning) warnings.push(service.warning)
    const serviceLine = describeService(service)
    if (serviceLine) summary.push(serviceLine)
    if (service.service === 'none' || service.warning) {
      const started = startAdapterProcess({
        name: 'opencode',
        label: 'OpenCode',
        entry,
        paths,
      })
      actions.push(...started.actions)
      const startedLine = describeService(started)
      if (startedLine) summary.push(startedLine)
    }
  }
  return {
    actions,
    warnings,
    summary,
    configPath: adapterConfigPath(),
    foregroundCommand: commands,
  }
}

export async function resolveOpenCodeConfig(args: string[]): Promise<OpenCodeConfig> {
  const discovery = await discoverOpenCode({
    ...(argValue(args, '--opencode-url') ? { url: argValue(args, '--opencode-url') } : {}),
    ...(argValue(args, '--opencode-username')
      ? { username: argValue(args, '--opencode-username') }
      : {}),
    ...(argValue(args, '--opencode-password')
      ? { password: argValue(args, '--opencode-password') }
      : {}),
    ...(argValue(args, '--opencode-path')
      ? { opencodePath: argValue(args, '--opencode-path') }
      : {}),
  })
  return discovery ?? (await promptOpenCode())
}

async function promptOpenCode(): Promise<OpenCodeConfig> {
  if (!stdin.isTTY) {
    throw new Error(
      'Could not discover OpenCode. Install OpenCode, pass --opencode-path <path>, pass --opencode-url and --opencode-password, or run interactively.'
    )
  }
  console.log('Could not discover a reachable OpenCode server or binary.')
  const url = (await prompt('OpenCode URL [http://127.0.0.1:4096]: ')) || 'http://127.0.0.1:4096'
  const username = (await prompt('OpenCode username [opencode]: ')) || 'opencode'
  const password = await prompt('OpenCode password (leave blank for none): ')
  const config = {
    url: url.replace(/\/+$/, ''),
    username,
    ...(password ? { password } : {}),
  }
  const probe = await new OpenCodeGateway({
    url: config.url,
    username: config.username,
    ...(config.password ? { password: config.password } : {}),
  }).probe(3_000)
  if (!probe.ok) {
    throw new Error(`OpenCode is still unreachable (${probe.code}): ${probe.message ?? ''}`)
  }
  return config
}

async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout })
  try {
    return (await rl.question(question)).trim()
  } finally {
    rl.close()
  }
}

export function uninstallOpenCodeCommand(args: string[]): void {
  const dryRun = hasFlag(args, '--dry-run')
  const purge = hasFlag(args, '--purge')
  const force = hasFlag(args, '--force')
  const actions = [...uninstallOpenCode({ force, dryRun }), ...uninstallDaemon({ purge, dryRun })]
  for (const action of actions) console.log(action)
}

function uninstallDaemon(input: { purge: boolean; dryRun: boolean }): string[] {
  const paths = openCodePaths()
  const actions: string[] = []
  if (!input.dryRun) {
    actions.push(
      ...removeAdapterService({
        name: 'opencode',
        label: 'OpenCode',
        entry: selfEntry(),
        paths,
      })
    )
    removeConfig()
    removeState(paths.statePath)
    actions.push(`remove adapter config ${adapterConfigPath()}`)
    if (input.purge) {
      removeIdentity()
      actions.push('remove harness identity and credential')
    }
  } else {
    actions.push(`remove adapter config ${adapterConfigPath()}`)
    if (input.purge) actions.push('remove harness identity and credential')
  }
  return actions
}
