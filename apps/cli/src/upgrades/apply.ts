import { applyUpdate, defaultBinDir, type UpdateResult } from '@clara/release'
import type { AdapterKind } from '../adapters/registry.ts'
import { upgradeAdapter, type InstallDeps } from '../adapters/install.ts'
import { disableAdapterLoginService } from '../adapters/login-service.ts'
import { adapterDesired, readComposition } from '../lifecycle/composition.ts'
import type { ClaraPaths } from '../paths.ts'
import type { Ports } from '../ports.ts'
import { installInterfaceCandidate, type InterfaceKind } from '../release/interfaces.ts'
import { refreshLoginService } from '../service/login-service.ts'
import { restartInstalledStack, withRestartFailureDetail } from '../service/restart.ts'
import { publicCheck, type UpgradeEntry, type UpgradeReport } from './types.ts'

export type CoreApplyResult = {
  result: UpdateResult
  restarted: boolean
  report: UpgradeReport
}

export async function applyCoreEntry(
  entry: UpgradeEntry,
  options: {
    paths: ClaraPaths
    ports: Ports
    wasRunning: boolean
    noRestart?: boolean
    quiet?: boolean
    onProgress?: (received: number, total: number) => void
    onWarning?: (message: string) => void
  }
): Promise<CoreApplyResult> {
  if (!entry.coreCheck) throw new Error('The core update check is missing.')
  const update = await applyUpdate({
    paths: options.paths,
    check: entry.coreCheck,
    ...(entry.source ? { registryId: entry.source } : {}),
    ...(entry.sourceUrl ? { registryUrl: entry.sourceUrl } : {}),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
  })
  const restart = options.wasRunning && !options.noRestart
  refreshLoginService(options.paths, update.binary, restart, options.onWarning)
  let restarted = false
  if (restart) {
    const outcome = await restartInstalledStack({
      paths: options.paths,
      ports: options.ports,
      binary: update.binary,
      ...(options.quiet ? { log: () => {}, error: () => {} } : {}),
    })
    if (outcome.code !== 0) {
      throw new Error(
        withRestartFailureDetail(
          `Clara ${update.version} was installed, but the stack did not restart.`,
          outcome.failures
        )
      )
    }
    restarted = true
  }
  return {
    result: update,
    restarted,
    report: {
      ...publicCheck(entry),
      status: entry.downgrade ? 'downgraded' : 'upgraded',
      from: entry.installed,
      to: update.version,
    },
  }
}

export type InterfaceApplyResult = {
  version: string
  path: string
  report: UpgradeReport
}

export async function applyInterfaceEntry(
  entry: UpgradeEntry,
  options: {
    paths: ClaraPaths
    binDir?: string
    onProgress?: (received: number, total: number) => void
    log?: (line: string) => void
  }
): Promise<InterfaceApplyResult> {
  const kind: InterfaceKind | undefined = entry.interfaceKind
  if (!kind || !entry.candidate) throw new Error('The interface update candidate is missing.')
  const info = await installInterfaceCandidate(kind, entry.candidate, {
    binDir: options.binDir ?? defaultBinDir(),
    ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    ...(options.log ? { log: options.log } : {}),
  })
  return {
    version: info.version,
    path: info.path,
    report: {
      ...publicCheck(entry),
      status: entry.downgrade ? 'downgraded' : 'upgraded',
      from: entry.installed,
      to: info.version,
    },
  }
}

export async function applyAdapterEntry(
  entry: UpgradeEntry,
  options: {
    paths: ClaraPaths
    registry: InstallDeps['registry']
    onProgress?: InstallDeps['onProgress']
    log?: (message: string) => void
    onPhase?: InstallDeps['onPhase']
    captureOutput?: boolean
  }
): Promise<UpgradeReport> {
  if (entry.kind !== 'adapter') throw new Error('The adapter update entry is invalid.')
  const kind = entry.name as AdapterKind
  const desired = adapterDesired(readComposition(options.paths), kind)
  const result = await upgradeAdapter(
    kind,
    {
      registry: options.registry,
      paths: options.paths,
      captureOutput: options.captureOutput ?? true,
      disableLoginService: disableAdapterLoginService,
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      ...(options.log ? { log: options.log } : {}),
      ...(options.onPhase ? { onPhase: options.onPhase } : {}),
    },
    {
      ...(entry.candidate ? { candidate: entry.candidate } : {}),
      ...(entry.downgrade ? { allowDowngrade: true } : {}),
      start: desired,
    }
  )
  const status = result.downgraded
    ? 'downgraded'
    : result.changed
      ? 'upgraded'
      : result.skipped
        ? 'skipped'
        : 'up-to-date'
  return {
    ...publicCheck(entry),
    status,
    ...(result.from ? { from: result.from } : {}),
    ...(result.to ? { to: result.to } : {}),
    ...(result.note ? { note: result.note } : {}),
    ...(result.warnings ? { warnings: result.warnings } : {}),
    ...(result.startError ? { startError: result.startError } : {}),
  }
}
