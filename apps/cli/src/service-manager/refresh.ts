import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { binaryLinkPath, defaultBinDir, type ClaraPaths } from '@clara/release'
import { autostartPath } from './autostart.ts'
import { applyPlan, detectService, installPlan, serviceState } from './index.ts'
import { launchdPaths, SYSTEMD_UNIT, systemdPaths } from './types.ts'
import type { ServiceKind, ServiceOptions, ServicePaths, ServicePlan } from './types.ts'

/** The paths a login service needs, derived from the packaged command's paths. */
export function servicePathsFrom(
  paths: ClaraPaths,
  env: NodeJS.ProcessEnv = process.env
): ServicePaths {
  const homeDir = env.HOME?.trim() || homedir()
  return {
    homeDir,
    configDir: paths.configDir,
    dataDir: paths.dataDir,
    cacheDir: paths.cacheDir,
    logDir: paths.logDir,
  }
}

/**
 * The command a login service should launch.
 *
 * Prefer the stable launcher the install keeps pointing at the active version,
 * so a unit written by `clara service install` never pins a version directory.
 * On Windows the copied `clara.exe` is preferred over the `.cmd` shim because
 * Task Scheduler starts an executable more reliably; POSIX has one path.
 */
export function loginServiceExecPath(
  input: {
    binDir?: string
    fallback?: string
    exists?: (path: string) => boolean
    /** Test seam; defaults to process.platform. */
    platform?: NodeJS.Platform
  } = {}
): string {
  const platform = input.platform ?? process.platform
  const binDir = input.binDir ?? defaultBinDir()
  const exists = input.exists ?? existsSync
  const executable = join(binDir, platform === 'win32' ? 'clara.exe' : 'clara')
  const launcher =
    platform === process.platform
      ? binaryLinkPath('clara', binDir)
      : join(binDir, platform === 'win32' ? 'clara.cmd' : 'clara')

  if (platform === 'win32') {
    if (exists(executable)) return executable
    if (exists(launcher)) return launcher
    return input.fallback ?? process.execPath
  }
  if (exists(launcher)) return launcher
  return input.fallback ?? process.execPath
}

/** True when a login service is installed, including an inactive unit. */
export function loginServiceInstalled(
  kind: ServiceKind,
  paths: ServicePaths,
  state = serviceState(kind, { ...paths, execPath: process.execPath }),
  exists: (path: string) => boolean = existsSync
): boolean {
  if (kind === 'none') return false
  if (kind === 'systemd') return exists(systemdPaths(paths).unit) || state.installed
  if (kind === 'launchd') return exists(launchdPaths(paths).plist) || state.installed
  if (kind === 'xdg-autostart') return exists(autostartPath(paths)) || state.installed
  return state.installed
}

/**
 * Build the plan that rewrites an installed login service for a new command
 * without starting a second supervisor.
 *
 * The explicit restart that follows an update starts the stack. Rewriting the
 * definition keeps the next login (or the init system's own restart) on the new
 * binary. On launchd the loaded job has to be unloaded first, or KeepAlive
 * respawns the old binary from the in-memory definition.
 */
export function refreshServicePlan(
  kind: ServiceKind,
  options: ServiceOptions,
  config: { detach?: boolean } = {}
): ServicePlan {
  if (kind === 'none') return { writes: [], removals: [], actions: [] }
  const plan = installPlan(kind, options)
  if (kind === 'systemd') {
    return {
      ...plan,
      actions: [
        { command: 'systemctl', args: ['--user', 'daemon-reload'] },
        { command: 'systemctl', args: ['--user', 'enable', SYSTEMD_UNIT] },
      ],
    }
  }
  if (kind === 'launchd') {
    return {
      ...plan,
      actions:
        config.detach === false ? [] : plan.actions.filter((action) => action.args[0] === 'unload'),
    }
  }
  if (kind === 'task-scheduler') {
    return {
      ...plan,
      actions: plan.actions.filter((action) => action.args.includes('/Create')),
    }
  }
  return { ...plan, actions: [] }
}

export type RefreshLoginServiceInput = {
  paths: ServicePaths
  binDir?: string
  /** Command to keep when no stable launcher exists. */
  fallbackExecPath?: string
  /** Unload the running login job so the explicit restart owns the new stack. */
  detach?: boolean
  /** Test seams. */
  kind?: ServiceKind
  installed?: boolean
  platform?: NodeJS.Platform
  exists?: (path: string) => boolean
  apply?: (plan: ServicePlan) => { actions: string[]; errors: string[] }
}

export type LoginServiceRefresh = {
  kind: ServiceKind
  installed: boolean
  changed: boolean
  execPath?: string
  errors: string[]
}

/**
 * Point an installed login service at the active command.
 *
 * Returns `changed: false` when no login service exists, so update, rollback,
 * and install silently skip hosts that start Clara by hand.
 */
export function refreshLoginService(input: RefreshLoginServiceInput): LoginServiceRefresh {
  const exists = input.exists ?? existsSync
  const kind = input.kind ?? detectService()
  if (kind === 'none') return { kind, installed: false, changed: false, errors: [] }

  const installed =
    input.installed ??
    loginServiceInstalled(
      kind,
      input.paths,
      serviceState(kind, { ...input.paths, execPath: process.execPath }),
      exists
    )
  if (!installed) return { kind, installed: false, changed: false, errors: [] }

  const execPath = loginServiceExecPath({
    ...(input.binDir ? { binDir: input.binDir } : {}),
    ...(input.fallbackExecPath ? { fallback: input.fallbackExecPath } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
    exists,
  })
  const plan = refreshServicePlan(
    kind,
    { ...input.paths, execPath },
    { detach: input.detach !== false }
  )
  const result = (input.apply ?? applyPlan)(plan)
  return { kind, installed: true, changed: true, execPath, errors: result.errors }
}

/** Convenience for command code that only has the packaged paths. */
export function refreshInstalledLoginService(input: {
  paths: ClaraPaths
  binDir?: string
  fallbackExecPath?: string
  detach?: boolean
}): LoginServiceRefresh {
  return refreshLoginService({
    paths: servicePathsFrom(input.paths),
    ...(input.binDir ? { binDir: input.binDir } : {}),
    ...(input.fallbackExecPath ? { fallbackExecPath: input.fallbackExecPath } : {}),
    ...(input.detach !== undefined ? { detach: input.detach } : {}),
  })
}
