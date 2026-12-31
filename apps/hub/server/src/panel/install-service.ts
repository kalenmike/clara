import {
  buildAdapterInstallLink,
  type AdapterInstallJob,
  type AdapterInstallJobInput,
  type PanelInstallDockerTargets,
  type PanelInstallInfo,
  type PanelInstallManifest,
  type PanelInstallSshTargets,
  type PanelInstallTargets,
} from '@clara/shared-types'
import {
  buildInstallPlan,
  detectHarnesses,
  harnessPathFlag,
  InstallJobService,
  InstallRequestError,
  isAdapterInstallMethod,
  listDockerTargets,
  listSshTargets,
  userToolPath,
  type DetectedHarness,
  quoteShellArgument,
  validateHarnessPath,
  validateKind,
  validateOpencodeUrl,
} from '@clara/adapter-install'
import { resolveCliCommand } from '../host/actions.ts'
import type { ServerConfig } from '../config.ts'
import type { RegistryService, ResolvedAdapterInstall } from '../registry/registry-service.ts'

type InstalledAdapterSource = {
  version?: string
  registryId?: string
  provider?: string
  sourceUrl?: string
}

export type InstallServiceOptions = {
  config: ServerConfig
  registry: RegistryService
  /** The adapter version and provenance a paired connection reports for a kind. */
  installedAdapter?: (kind: string) => InstalledAdapterSource | undefined
  /** Override the job executor in tests. */
  jobs?: InstallJobService
  /** Override target discovery in tests. */
  sshTargets?: () => Promise<PanelInstallSshTargets>
  dockerTargets?: () => Promise<PanelInstallDockerTargets>
  /** Override the PATH for local installs in tests. */
  toolPath?: () => Promise<string>
  /** Override the host platform in tests. */
  platform?: NodeJS.Platform
  log: (message: string, detail?: unknown) => void
}

/**
 * Issues adapter install offers and runs install jobs on the hub machine. The
 * machine that owns the harness executes the checksummed script; a browser-only
 * person copies the one-line command instead.
 */
export class InstallService {
  private readonly options: InstallServiceOptions
  private readonly registry: RegistryService
  private readonly jobs: InstallJobService

  constructor(options: InstallServiceOptions) {
    this.options = options
    this.registry = options.registry
    this.jobs = options.jobs ?? new InstallJobService()
  }

  /** Discover the SSH and Docker install targets on the hub machine. */
  async targets(): Promise<PanelInstallTargets> {
    const [ssh, docker] = await Promise.all([
      (this.options.sshTargets ?? listSshTargets)(),
      (this.options.dockerTargets ?? listDockerTargets)(),
    ])
    return { ssh, docker }
  }

  /** Detect the harnesses the hub's user has installed. */
  harnesses(): Promise<DetectedHarness[]> {
    return detectHarnesses()
  }

  /** Resolve the manifest and start one install job on the hub machine. */
  async start(input: AdapterInstallJobInput): Promise<AdapterInstallJob> {
    const kind = validateKind(input.kind)
    if (!isAdapterInstallMethod(input.method)) {
      throw new InstallRequestError(400, 'invalid_method', 'Choose a supported install method')
    }
    const opencodeUrl = validateOpencodeUrl(input.opencodeUrl)
    const harnessPath = validateHarnessPath(input.harnessPath)
    const resolved = await this.registry.resolveAdapter(kind, input.registryId)
    const windows = (this.options.platform ?? process.platform) === 'win32'
    const plan = buildInstallPlan({
      kind,
      method: input.method,
      manifest: resolved.manifest,
      pairingCode: input.pairingCode,
      ...(input.host ? { host: input.host } : {}),
      ...(input.container ? { container: input.container } : {}),
      ...(opencodeUrl ? { opencodeUrl } : {}),
      ...(harnessPath ? { harnessPath } : {}),
      ...(resolved.sourceUrl ? { registryUrl: resolved.sourceUrl } : {}),
      ...(windows
        ? {
            localCli: {
              command: resolveCliCommand(process.env.CLARA_CLI_COMMAND),
              ...(resolved.registryId ? { registryId: resolved.registryId } : {}),
            },
          }
        : {}),
    })
    // The installer looks for the harness, which a login service's PATH misses.
    const path =
      input.method === 'local' ? await (this.options.toolPath ?? userToolPath)() : undefined
    return this.jobs.start({
      kind,
      method: input.method,
      target: plan.target,
      command: plan.command,
      args: plan.args,
      ...(path ? { env: { ...process.env, PATH: path } } : {}),
    })
  }

  job(id: string): AdapterInstallJob | undefined {
    return this.jobs.job(id)
  }

  cancel(id: string): boolean {
    return this.jobs.cancel(id)
  }

  async info(force = false): Promise<PanelInstallInfo> {
    const registry = await this.registry.adapterCatalog(force)
    const installed = this.options.installedAdapter
    const entries = installed
      ? registry.entries.map((entry) => {
          const source = installed(entry.kind)
          if (!source?.version) return entry
          // An adapter can be paired and connected without reporting
          // provenance. Fall back to the winner so the panel still shows the
          // source the user would install from today.
          return {
            ...entry,
            installedVersion: source.version,
            ...(source.registryId
              ? {
                  installedRegistryId: source.registryId,
                  installedProvider: source.provider ?? 'clara',
                  ...(source.sourceUrl ? { installedSourceUrl: source.sourceUrl } : {}),
                }
              : entry.registryId
                ? {
                    installedRegistryId: entry.registryId,
                    installedProvider: entry.provider,
                    ...(entry.sourceUrl ? { installedSourceUrl: entry.sourceUrl } : {}),
                  }
                : {}),
          }
        })
      : registry.entries
    const info = { ...registry, entries }
    return { enabled: true, available: true, registry: info }
  }

  async manifest(kind: string, registryId?: string): Promise<ResolvedAdapterInstall> {
    return this.registry.resolveAdapter(kind, registryId)
  }

  /** The newest published adapter across active sources, for self-update. */
  async latestManifest(kind: string): Promise<ResolvedAdapterInstall> {
    return this.registry.resolveLatestAdapter(kind)
  }

  /** The one-line command a browser or terminal user can run. */
  command(
    manifest: PanelInstallManifest,
    code: string,
    opencodeUrl?: string,
    sourceUrl?: string,
    harnessPath?: string
  ): string {
    const harnessArgs: string[] = []
    if (opencodeUrl) {
      harnessArgs.push(quoteShellArgument('--opencode-url'), quoteShellArgument(opencodeUrl))
    }
    const harnessFlag = harnessPathFlag(manifest.harness)
    if (harnessFlag && harnessPath) {
      harnessArgs.push(quoteShellArgument(harnessFlag), quoteShellArgument(harnessPath))
    }
    const harnessUrl = harnessArgs.length ? ` ${harnessArgs.join(' ')}` : ''
    const registry = sourceUrl ? `CLARA_ADAPTER_REGISTRY_URL=${quoteShellArgument(sourceUrl)} ` : ''
    return `curl -fsSL ${manifest.install} | ${registry}sh -s -- --pair ${code}${harnessUrl}`
  }

  deepLink(code: string, kind?: string): string {
    return buildAdapterInstallLink(code, kind)
  }

  /** Cancel running installs when the hub shuts down. */
  close(): void {
    this.jobs.close()
  }
}
