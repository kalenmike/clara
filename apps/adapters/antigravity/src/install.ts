import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  REINSTALL_GRANT_MESSAGE,
  adapterLogSize,
  adapterVersion,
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
} from '@clara/adapter-runtime'
import {
  adapterConfigPath,
  adapterLogPath,
  loadIdentity,
  antigravityPaths,
  removeConfig,
  removeIdentity,
  writeConfig,
  type AdapterConfig,
} from './config.ts'
import { ANTIGRAVITY_CAPABILITIES } from './capabilities.ts'
import {
  antigravityVersionWarning,
  deleteConversation,
  probeAntigravity,
  resolveAntigravityConfig,
  type AntigravityInstallOptions,
} from './discover.ts'
import { AcpControl } from './acp/control.ts'
import { toAntigravityError } from './errors.ts'
import { antigravityAdapterDaemonEntry } from './package-paths.ts'

const ADAPTER_VERSION = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')

export type InstallResult = {
  actions: string[]
  warnings: string[]
  summary: string[]
  configPath: string
  foregroundCommand: string
}

/**
 * Listing works without a login, so open the session Antigravity needs for a
 * thread. This catches a signed-out machine before pairing, not at first use.
 */
async function checkSession(binary: string): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), 'clara-antigravity-install-'))
  const control = new AcpControl(binary, scratch)
  try {
    const session = await control.runIn(scratch, (client) => client.newSession(scratch))
    await deleteConversation(binary, session.sessionId)
  } catch (cause) {
    throw new Error(toAntigravityError(cause).message, { cause })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** Pair the adapter and install its user service. */
export async function installAntigravity(
  options: AntigravityInstallOptions
): Promise<InstallResult> {
  const pairing = await resolveInstallPairing({
    name: 'antigravity',
    label: 'Antigravity',
    paths: antigravityPaths(),
    ...(options.pair ? { pair: options.pair } : {}),
    ...(options.reusePairing ? { reuse: true } : {}),
  })

  const antigravity = resolveAntigravityConfig(options)
  const binary = antigravity.agyPath ?? 'agy'
  const probe = await probeAntigravity(antigravity)
  if (!probe.ok) throw new Error(`Antigravity is not ready: ${probe.message ?? probe.code}`)
  if (!options.dryRun) await checkSession(binary)

  const entry = antigravityAdapterDaemonEntry()
  const commands = foregroundCommand(entry)
  const found = `Antigravity ${probe.version ?? '(unknown version)'} at ${binary}`
  const actions = [`use ${found}`]
  const warnings: string[] = []
  const versionWarning = antigravityVersionWarning(probe.version)
  if (versionWarning) warnings.push(versionWarning)
  const summary = [`Found ${found}`]

  const identity = loadIdentity()
  // Save the config before enrollment so a lost enrollment response can still
  // reconnect with the stored credential.
  const config: AdapterConfig = {
    ...identity,
    wsUrl: pairing.wsUrl,
    grant: pairing.grant ?? '',
    antigravity,
    label: 'Antigravity',
  }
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
          kind: 'antigravity',
          label: 'Antigravity',
          adapterId: identity.adapterId,
          key: identity.key,
          adapterVersion: ADAPTER_VERSION,
          ...(probe.version ? { harnessVersion: probe.version } : {}),
          capabilities: ANTIGRAVITY_CAPABILITIES,
        })
        connection = result.connectionId
        deviceGrant = result.relayGrant?.grant
      }
    } catch (cause) {
      if (options.dryRun) throw new Error(describeError(cause), { cause })
      warnings.push(describeError(cause))
      actions.push(`pair adapter ${identity.harnessId} (enrollment response missing)`)
      const failure = enrollmentFailure({
        name: 'antigravity',
        label: 'Antigravity',
        entry,
        wsUrl: pairing.wsUrl,
        configPath: adapterConfigPath(),
        logPath: adapterLogPath(),
        cause,
      })
      if (options.noService) throw failure
      const paths = antigravityPaths()
      const offset = adapterLogSize(paths)
      const started = startAdapterProcess({
        name: 'antigravity',
        label: 'Antigravity',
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
    const paths = antigravityPaths()
    const service = installAdapterService({
      name: 'antigravity',
      label: 'Antigravity',
      entry,
      paths,
    })
    actions.push(...service.actions)
    if (service.warning) warnings.push(service.warning)
    const serviceLine = describeService(service)
    if (serviceLine) summary.push(serviceLine)
    if (service.service === 'none' || service.warning) {
      const started = startAdapterProcess({
        name: 'antigravity',
        label: 'Antigravity',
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

export function uninstallAntigravityCommand(args: string[]): void {
  const dryRun = hasFlag(args, '--dry-run')
  const purge = hasFlag(args, '--purge')
  const paths = antigravityPaths()
  const actions: string[] = []
  if (!dryRun) {
    actions.push(
      ...removeAdapterService({
        name: 'antigravity',
        label: 'Antigravity',
        entry: selfEntry(),
        paths,
      })
    )
    removeConfig()
    removeState(paths.statePath)
    actions.push(`remove adapter config ${adapterConfigPath()}`)
    if (purge) {
      removeIdentity()
      actions.push('remove harness identity and credential')
    }
  } else {
    actions.push(`remove adapter config ${adapterConfigPath()}`)
    if (purge) actions.push('remove harness identity and credential')
  }
  for (const action of actions) console.log(action)
}
