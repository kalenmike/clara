import {
  buildAdapterInstallLink,
  type PanelInstallInfo,
  type PanelInstallManifest,
} from '@clara/shared-types'
import { quoteShellArgument } from '@clara/adapter-install'
import type { ServerConfig } from '../config.ts'
import { PanelControlError } from './controls.ts'
import type { RegistryService, ResolvedAdapterInstall } from '../registry/registry-service.ts'

export type InstalledAdapterSource = {
  version?: string
  registryId?: string
  provider?: string
  sourceUrl?: string
}

export type InstallServiceOptions = {
  config: ServerConfig
  registry: RegistryService
  isEnabled: () => boolean
  /** The adapter version and provenance a paired connection reports for a kind. */
  installedAdapter?: (kind: string) => InstalledAdapterSource | undefined
  log: (message: string, detail?: unknown) => void
}

/**
 * Issues adapter install offers. The hub reads the chosen registry source and
 * builds the one-line command, but the machine that runs the harness executes
 * it. A browser-only person copies the command; the desktop client runs it.
 */
export class InstallService {
  private readonly options: InstallServiceOptions
  private readonly registry: RegistryService

  constructor(options: InstallServiceOptions) {
    this.options = options
    this.registry = options.registry
  }

  async info(force = false): Promise<PanelInstallInfo> {
    const enabled = this.options.isEnabled()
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
    if (enabled) return { enabled, available: true, registry: info }
    return {
      enabled,
      available: false,
      reason:
        'Adapter setup is off. Turn it on in Settings → Adapter downloads to share install commands.',
      registry: info,
    }
  }

  async manifest(kind: string, registryId?: string): Promise<ResolvedAdapterInstall> {
    if (!this.options.isEnabled()) {
      throw new PanelControlError(
        403,
        'install_disabled',
        'Adapter setup is off. Turn it on in Settings → Adapter downloads.'
      )
    }
    return this.registry.resolveAdapter(kind, registryId)
  }

  /** The one-line command a browser or terminal user can run. */
  command(
    manifest: PanelInstallManifest,
    code: string,
    opencodeUrl?: string,
    sourceUrl?: string
  ): string {
    const harnessUrl = opencodeUrl
      ? ` ${quoteShellArgument('--opencode-url')} ${quoteShellArgument(opencodeUrl)}`
      : ''
    const registry = sourceUrl ? `CLARA_ADAPTER_REGISTRY_URL=${quoteShellArgument(sourceUrl)} ` : ''
    return `curl -fsSL ${manifest.install} | ${registry}sh -s -- --pair ${code}${harnessUrl}`
  }

  deepLink(code: string, kind?: string): string {
    return buildAdapterInstallLink(code, kind)
  }

  /** No background work to stop; kept for the hub lifecycle. */
  close(): void {}
}
