export {
  adapterRegistryBase,
  buildInstallPlan,
  buildInstallScript,
  dockerInvocation,
  INSTALL_KINDS,
  harnessPathFlag,
  installLabel,
  isAdapterInstallMethod,
  quoteShellArgument,
  sshInvocation,
  validateDockerTarget,
  validateHarnessPath,
  validateKind,
  validateOpencodeUrl,
  validateSshTarget,
  type DockerInstallTarget,
  type InstallScriptInput,
  type SshInstallTarget,
} from './command.ts'
export { InstallRequestError, readInstallFailure, type InstallFailure } from './errors.ts'
export {
  detectHarnesses,
  userToolPath,
  type DetectedHarness,
  type HarnessDetectionOptions,
} from './harnesses.ts'
export { InstallJobService, type InstallJobServiceOptions } from './job.ts'
export { runProcess } from './runner.ts'
export {
  mergePath,
  readShellPath,
  SHELL_PATH_TIMEOUT_MS,
  userShell,
  type ShellPathOptions,
} from './shell-path.ts'
export {
  listDockerTargets,
  listSshTargets,
  parseDockerGateways,
  parseDockerPs,
  readSshHosts,
  type DockerTargetsOptions,
  type SshTargetsOptions,
} from './targets.ts'
export type {
  AdapterInstallJob,
  AdapterInstallJobState,
  AdapterInstallMethod,
  CommandResult,
  InstallPlan,
  InstallPlanInput,
  InstallRunResult,
  InstallRunner,
  RunCommand,
} from './types.ts'
