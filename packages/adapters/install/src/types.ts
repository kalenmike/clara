import type {
  AdapterInstallJob,
  AdapterInstallJobState,
  AdapterInstallMethod,
  PanelInstallManifest,
} from '@clara/shared-types'

export type { AdapterInstallJob, AdapterInstallJobState, AdapterInstallMethod }

export type CommandResult = {
  stdout: string
  stderr: string
}

export type RunCommand = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer: number }
) => Promise<CommandResult>

export type InstallRunResult = {
  exitCode: number | null
  signal?: NodeJS.Signals | null
}

export type InstallRunner = (
  command: string,
  args: string[],
  onLine: (line: string) => void,
  signal: AbortSignal,
  env?: NodeJS.ProcessEnv
) => Promise<InstallRunResult>

export type InstallPlanInput = {
  kind: string
  method: AdapterInstallMethod
  manifest: PanelInstallManifest
  pairingCode: string
  opencodeUrl?: string
  harnessPath?: string
  /** Registry base recorded by the adapter for later self-updates. */
  registryUrl?: string
  host?: {
    alias?: string
    hostname?: string
    user?: string
    port?: number
  }
  container?: string
  /** Set on a hub without a POSIX shell; its `clara` command installs instead. */
  localCli?: { command: string; registryId?: string }
}

export type InstallPlan = {
  command: string
  args: string[]
  target: string
  /** Absent when a command other than the install script runs. */
  script?: string
}
