import {
  PROVIDER_SECTIONS,
  REGISTRY_SCHEMA_VERSION,
  normalizeRegistryBaseUrl,
  parseRegistryMasterIndex,
  parseRegistryProviderIndex,
  parseRegistrySectionIndex,
  type RegistryDocumentRef,
  type ProviderRegistrySection,
} from '@clara/registry'
import type {
  AdapterKind,
  AdapterReleaseHistory,
  BuildRegistryOptions,
  BuildRegistryResult,
  CoreRelease,
  SitePackage,
} from './types.ts'
import { RegistryWriter, publicKeyBase64 } from './write.ts'
import { publishPackage, publishPackageHistory, type PublishVersionInput } from './publish.ts'
import { latestStableRelease } from './materials.ts'
import { writeAdapterInstaller, writeInstallers } from './installers.ts'
import { writeSite } from './site.ts'

const PROVIDER = 'clara'
const PROVIDER_NAME = 'Clara'
const ADAPTER_ORDER: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const ADAPTER_NAMES: Record<AdapterKind, string> = {
  opencode: 'OpenCode adapter',
  claude: 'Claude Code adapter',
  pi: 'Pi adapter',
  antigravity: 'Antigravity adapter',
  codex: 'Codex adapter',
}

/**
 * Build the canonical v1 static tree. Documents are written bottom-up so every
 * parent reference hashes the exact child bytes.
 */
export function buildRegistry(options: BuildRegistryOptions): BuildRegistryResult {
  const full = options.full ?? true
  const explicitSections = options.sections !== undefined
  const baseUrl = normalizeRegistryBaseUrl(options.baseUrl, 'registry base URL')
  const now = options.now ?? new Date()
  const includeSections: ProviderRegistrySection[] = explicitSections
    ? normalizeSections(options.sections!)
    : full
      ? ['interfaces', 'adapters', 'plugins', 'themes']
      : ['adapters', 'themes']
  const requireFull = full && !explicitSections

  if (requireFull && !options.core?.length) {
    throw new Error('A full registry needs at least one core release.')
  }
  if (requireFull && !options.desktop?.length) {
    throw new Error('A full registry needs at least one desktop release.')
  }
  if (requireFull && !options.tui?.length) {
    throw new Error('A full registry needs at least one terminal release.')
  }
  if (requireFull && !options.adapters) {
    throw new Error('A full registry needs adapter release histories.')
  }
  if (requireFull && options.adapters) validateAdapterHistories(options.adapters)
  if (!options.signingKey && !options.allowUnsigned) {
    throw new Error('Set CLARA_RELEASE_SIGNING_KEY to an Ed25519 private key.')
  }

  const writer = new RegistryWriter(options.outDir)
  const packages: SitePackage[] = []
  const corePackages: Record<string, RegistryDocumentRef> = {}
  const providerPackages: Partial<
    Record<ProviderRegistrySection, Record<string, RegistryDocumentRef>>
  > = {}

  let coreVersion: string | undefined
  if (options.core?.length) {
    const latest = newestStable(options.core, 'core')
    coreVersion = latest.version
    let installRel: string | undefined
    if (options.signingKey) {
      installRel = writeInstallers(writer, latest, options.signingKey, {
        baseUrl,
        templatesDir: options.templatesDir,
        now,
      }).installRel
    }
    const versions = options.core.map((release) => ({
      ...releaseVersionInput(release),
      ...(release.version === latest.version && installRel ? { installRel } : {}),
    }))
    const published = publishPackageHistory(writer, {
      section: 'core',
      product: PROVIDER,
      name: 'Clara',
      description: 'The Clara command, hub service, engine, and web client.',
      versions,
      latest: latest.version,
    })
    packages.push(published.site)
    corePackages[PROVIDER] = writer.ref('core/index.json', published.packageRel)
  }

  const coreIndex = parseRegistrySectionIndex(
    {
      schemaVersion: REGISTRY_SCHEMA_VERSION,
      section: 'core',
      generatedAt: now.toISOString(),
      packages: corePackages,
    },
    'core'
  )
  writer.writeJson('core/index.json', coreIndex)
  if (options.signingKey) writer.sign('core/index.json', options.signingKey)

  if (options.desktop?.length) {
    const latest = newestStable(options.desktop, 'desktop')
    const published = publishPackageHistory(writer, {
      section: 'interfaces',
      provider: PROVIDER,
      product: 'desktop',
      name: 'Clara Desktop',
      description: 'The Clara desktop shell for macOS, Linux, and Windows.',
      versions: options.desktop.map(releaseVersionInput),
      latest: latest.version,
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'interfaces', 'desktop', published.packageRel, writer)
  }

  if (options.tui?.length) {
    const latest = newestStable(options.tui, 'terminal')
    const published = publishPackageHistory(writer, {
      section: 'interfaces',
      provider: PROVIDER,
      product: 'tui',
      name: 'Clara Terminal',
      description: 'The Clara full-screen terminal client.',
      versions: options.tui.map(releaseVersionInput),
      latest: latest.version,
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'interfaces', 'tui', published.packageRel, writer)
  }

  if (options.adapters) {
    for (const kind of ADAPTER_ORDER) {
      const history = options.adapters[kind]
      if (!history?.length) continue
      const latest = newestStable(history, `${kind} adapter`)
      const versions: PublishVersionInput[] = []
      for (const release of history) {
        const artifacts = release.adapters[kind]
        if (!artifacts) {
          throw new Error(`Adapter release ${release.tag} has no ${kind} artifacts.`)
        }
        const installerRel = writeAdapterInstaller(writer, {
          kind,
          version: release.version,
          artifacts,
          baseUrl,
          templatesDir: options.templatesDir,
        })
        versions.push({
          version: release.version,
          ...(release.publishedAt ? { publishedAt: release.publishedAt } : {}),
          artifacts,
          installRel: installerRel,
        })
      }
      const published = publishPackageHistory(writer, {
        section: 'adapters',
        provider: PROVIDER,
        product: kind,
        name: ADAPTER_NAMES[kind],
        description: `The ${ADAPTER_NAMES[kind]} for Clara.`,
        versions,
        latest: latest.version,
      })
      packages.push(published.site)
      addProviderPackage(providerPackages, 'adapters', kind, published.packageRel, writer)
    }
  }

  if (includeSections.includes('plugins')) {
    providerPackages.plugins = {}
  }

  for (const theme of [...(options.themes ?? [])].sort((left, right) =>
    left.id.localeCompare(right.id)
  )) {
    const directory = `providers/${PROVIDER}/themes/${theme.id}`
    const themeRel = `${directory}/${theme.version}/themes/${theme.file}`
    writer.write(themeRel, theme.bytes)
    const published = publishPackage(writer, {
      section: 'themes',
      provider: PROVIDER,
      product: theme.id,
      name: theme.name,
      description: `A ${theme.name} theme for Clara.`,
      version: theme.version,
      themes: [{ rel: themeRel, id: theme.id, name: theme.name }],
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'themes', theme.id, published.packageRel, writer)
  }

  writeSections(writer, includeSections, providerPackages, options, now)
  writeMaster(writer, includeSections, options, now)
  writeSite(writer, packages, {
    baseUrl,
    generatedAt: now,
    installCommand: Boolean(options.core?.length && options.signingKey),
  })

  return { packages, ...(coreVersion ? { coreVersion } : {}) }
}

function normalizeSections(
  sections: readonly ProviderRegistrySection[]
): ProviderRegistrySection[] {
  for (const section of sections) {
    if (!(PROVIDER_SECTIONS as readonly string[]).includes(section)) {
      throw new Error(`Unknown provider registry section ${String(section)}.`)
    }
  }
  const selected = new Set(sections)
  return PROVIDER_SECTIONS.filter((section) => selected.has(section))
}

function validateAdapterHistories(histories: AdapterReleaseHistory): void {
  for (const kind of ADAPTER_ORDER) {
    // The official registry must still build before the first Codex release.
    if (kind === 'codex' && !histories.codex?.length) continue
    if (!histories[kind]?.length) {
      throw new Error(`A full registry needs at least one ${kind} adapter release.`)
    }
  }
}

function newestStable<T extends { version: string }>(releases: readonly T[], label: string): T {
  const latest = latestStableRelease(releases)
  if (!latest) throw new Error(`A ${label} history needs at least one release.`)
  return latest
}

function releaseVersionInput(release: CoreRelease): PublishVersionInput {
  return {
    version: release.version,
    ...(release.publishedAt ? { publishedAt: release.publishedAt } : {}),
    artifacts: release.artifacts,
  }
}

function addProviderPackage(
  packages: Partial<Record<ProviderRegistrySection, Record<string, RegistryDocumentRef>>>,
  section: ProviderRegistrySection,
  product: string,
  packageRel: string,
  writer: RegistryWriter
): void {
  const list = packages[section] ?? {}
  list[product] = writer.ref(`providers/${PROVIDER}/${section}/index.json`, packageRel)
  packages[section] = list
}

function writeSections(
  writer: RegistryWriter,
  sections: readonly ProviderRegistrySection[],
  providerPackages: Partial<Record<ProviderRegistrySection, Record<string, RegistryDocumentRef>>>,
  options: BuildRegistryOptions,
  now: Date
): void {
  const providerSectionRefs: Partial<Record<ProviderRegistrySection, RegistryDocumentRef>> = {}
  for (const section of sections) {
    const listRel = `providers/${PROVIDER}/${section}/index.json`
    const list = parseRegistrySectionIndex(
      {
        schemaVersion: REGISTRY_SCHEMA_VERSION,
        section,
        provider: PROVIDER,
        packages: providerPackages[section] ?? {},
      },
      section
    )
    writer.writeJson(listRel, list)
    providerSectionRefs[section] = writer.ref(`providers/${PROVIDER}/index.json`, listRel)
  }

  const provider = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    provider: {
      id: PROVIDER,
      name: PROVIDER_NAME,
      homepage: 'https://clara.kalenmichael.com',
      ...(options.signingKey ? { publicKey: publicKeyBase64(options.signingKey) } : {}),
    },
    sections: providerSectionRefs,
  }
  writer.writeJson(`providers/${PROVIDER}/index.json`, parseRegistryProviderIndex(provider))

  for (const section of sections) {
    const sectionRel = `${section}/index.json`
    const index = parseRegistrySectionIndex(
      {
        schemaVersion: REGISTRY_SCHEMA_VERSION,
        section,
        generatedAt: now.toISOString(),
        providers: {
          [PROVIDER]: writer.ref(sectionRel, `providers/${PROVIDER}/index.json`),
        },
      },
      section
    )
    writer.writeJson(sectionRel, index)
  }
}

function writeMaster(
  writer: RegistryWriter,
  sections: readonly ProviderRegistrySection[],
  options: BuildRegistryOptions,
  now: Date
): void {
  const masterSections: Partial<Record<string, RegistryDocumentRef>> = {
    core: writer.ref('index.json', 'core/index.json'),
  }
  for (const section of sections) {
    masterSections[section] = writer.ref('index.json', `${section}/index.json`)
  }
  const master = parseRegistryMasterIndex({
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    sections: masterSections,
  })
  writer.writeJson('index.json', master)
  if (options.signingKey) writer.sign('index.json', options.signingKey)
}
