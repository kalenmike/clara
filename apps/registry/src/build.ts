import {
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
  BuildRegistryOptions,
  BuildRegistryResult,
  SitePackage,
} from './types.ts'
import { RegistryWriter, publicKeyBase64 } from './write.ts'
import { publishPackage } from './publish.ts'
import { writeAdapterInstaller, writeInstallers } from './installers.ts'
import { writeSite } from './site.ts'

const PROVIDER = 'clara'
const PROVIDER_NAME = 'Clara'
const ADAPTER_ORDER: AdapterKind[] = ['opencode', 'claude', 'pi']
const ADAPTER_NAMES: Record<AdapterKind, string> = {
  opencode: 'OpenCode adapter',
  claude: 'Claude Code adapter',
  pi: 'Pi adapter',
}

/**
 * Build the canonical v1 static tree. Documents are written bottom-up so every
 * parent reference hashes the exact child bytes.
 */
export function buildRegistry(options: BuildRegistryOptions): BuildRegistryResult {
  const full = options.full ?? true
  const baseUrl = normalizeRegistryBaseUrl(options.baseUrl, 'registry base URL')
  const now = options.now ?? new Date()
  const includeSections: ProviderRegistrySection[] = full
    ? ['interfaces', 'adapters', 'plugins', 'themes']
    : ['adapters', 'themes']

  if (full && !options.core) throw new Error('A full registry needs a core release.')
  if (full && !options.desktop) throw new Error('A full registry needs a desktop release.')
  if (full && !options.tui) throw new Error('A full registry needs a terminal release.')
  if (full && !options.adapters) throw new Error('A full registry needs an adapter release.')
  if (full && options.adapters) {
    for (const kind of ADAPTER_ORDER) {
      if (!options.adapters.adapters[kind]) {
        throw new Error(`A full registry needs the ${kind} adapter release assets.`)
      }
    }
  }
  if (!options.signingKey && !options.allowUnsigned) {
    throw new Error('Set CLARA_RELEASE_SIGNING_KEY to an Ed25519 private key.')
  }

  const writer = new RegistryWriter(options.outDir)
  const packages: SitePackage[] = []
  const corePackages: Record<string, RegistryDocumentRef> = {}
  const providerPackages: Partial<
    Record<ProviderRegistrySection, Record<string, RegistryDocumentRef>>
  > = {}

  let installRel: string | undefined
  if (options.core) {
    if (options.signingKey) {
      installRel = writeInstallers(writer, options.core, options.signingKey, {
        baseUrl,
        templatesDir: options.templatesDir,
        now,
      }).installRel
    }
    const published = publishPackage(writer, {
      section: 'core',
      product: PROVIDER,
      name: 'Clara',
      description: 'The Clara command, hub service, engine, and web client.',
      version: options.core.version,
      ...(options.core.publishedAt ? { publishedAt: options.core.publishedAt } : {}),
      artifacts: options.core.artifacts,
      ...(installRel ? { installRel } : {}),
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

  if (options.desktop) {
    const published = publishPackage(writer, {
      section: 'interfaces',
      provider: PROVIDER,
      product: 'desktop',
      name: 'Clara Desktop',
      description: 'The Clara desktop shell for macOS, Linux, and Windows.',
      version: options.desktop.version,
      ...(options.desktop.publishedAt ? { publishedAt: options.desktop.publishedAt } : {}),
      artifacts: options.desktop.artifacts,
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'interfaces', 'desktop', published.packageRel, writer)
  }

  if (options.tui) {
    const published = publishPackage(writer, {
      section: 'interfaces',
      provider: PROVIDER,
      product: 'tui',
      name: 'Clara Terminal',
      description: 'The Clara full-screen terminal client.',
      version: options.tui.version,
      ...(options.tui.publishedAt ? { publishedAt: options.tui.publishedAt } : {}),
      artifacts: options.tui.artifacts,
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'interfaces', 'tui', published.packageRel, writer)
  }

  for (const kind of ADAPTER_ORDER) {
    const artifacts = options.adapters?.adapters[kind]
    if (!artifacts || !options.adapters) continue
    const installerRel = writeAdapterInstaller(writer, {
      kind,
      version: options.adapters.version,
      artifacts,
      baseUrl,
      templatesDir: options.templatesDir,
    })
    const published = publishPackage(writer, {
      section: 'adapters',
      provider: PROVIDER,
      product: kind,
      name: ADAPTER_NAMES[kind],
      description: `The ${ADAPTER_NAMES[kind]} for Clara.`,
      version: options.adapters.version,
      ...(options.adapters.publishedAt ? { publishedAt: options.adapters.publishedAt } : {}),
      artifacts,
      installRel: installerRel,
    })
    packages.push(published.site)
    addProviderPackage(providerPackages, 'adapters', kind, published.packageRel, writer)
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
    installCommand: Boolean(options.core && options.signingKey),
  })

  return { packages, ...(options.core ? { coreVersion: options.core.version } : {}) }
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
