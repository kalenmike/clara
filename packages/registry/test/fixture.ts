/**
 * Local, network-free registry fixtures.
 *
 * Every test builds the real hash chain bottom-up: version manifests reference
 * artifact bytes, package manifests reference versions, and the master index
 * references section indexes. Nothing touches the network.
 */

import { generateKeyPairSync, sign as signBytes, type KeyObject } from 'node:crypto'
import { posix } from 'node:path'
import { sha256Hex } from '../src/verify.ts'
import { REGISTRY_SCHEMA_VERSION } from '../src/types.ts'
import type {
  RegistryArtifact,
  RegistryDocumentRef,
  RegistryInstallScript,
  RegistryMasterIndex,
  RegistryPackageManifest,
  RegistryPluginEntry,
  RegistryProviderIndex,
  RegistrySection,
  RegistrySectionIndex,
  RegistryThemeFile,
  RegistryVersionManifest,
} from '../src/types.ts'

export type FixtureFile = {
  bytes: Buffer
  sign?: KeyObject
}

export type FixtureTheme = {
  file: string
  content: string
  id?: string
  name?: string
  variant?: 'light' | 'dark'
}

export type FixturePlugin = {
  id: string
  content: string
  target?: string
  name?: string
}

export type FixturePackage = {
  section: RegistrySection
  provider?: string
  product: string
  version?: string
  name?: string
  description?: string
  latest?: string
  artifacts?: Record<string, string>
  themes?: FixtureTheme[]
  plugins?: FixturePlugin[]
  install?: string
}

export type PublishOptions = {
  signMaster?: boolean
  signCore?: boolean
  masterSections?: RegistrySection[]
}

export class RegistryFixture {
  readonly baseUrl: string
  readonly keyPair = generateKeyPairSync('ed25519')
  readonly publicPem = this.keyPair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  readonly publicBase64 = Buffer.from(
    this.keyPair.publicKey.export({ type: 'spki', format: 'der' })
  ).toString('base64')
  readonly files = new Map<string, FixtureFile>()
  readonly requests: string[] = []

  constructor(baseUrl = 'https://registry.test/v1') {
    this.baseUrl = baseUrl
  }

  fetch = async (input: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    this.requests.push(url)
    const file = this.files.get(url)
    if (!file) return new Response('not found', { status: 404 })
    return new Response(new Uint8Array(file.bytes), { status: 200 })
  }

  write(path: string, bytes: Buffer, signWith?: KeyObject): void {
    this.files.set(`${this.baseUrl}/${path}`, { bytes, ...(signWith ? { sign: signWith } : {}) })
  }

  writeJson(path: string, value: unknown, signWith?: KeyObject): void {
    this.write(path, Buffer.from(JSON.stringify(value)), signWith)
  }

  writeDocument(
    path: string,
    value: unknown,
    options: { sign?: boolean; key?: KeyObject } = {}
  ): RegistryDocumentRef {
    const bytes = Buffer.from(JSON.stringify(value))
    this.write(path, bytes)
    if (options.sign) this.signature(path, options.key ?? this.keyPair.privateKey)
    return { url: `${this.baseUrl}/${path}`, sha256: sha256Hex(bytes) }
  }

  writeFile(path: string, content: string): RegistryDocumentRef {
    const bytes = Buffer.from(content)
    this.write(path, bytes)
    return { url: path, sha256: sha256Hex(bytes) }
  }

  signature(path: string, key: KeyObject = this.keyPair.privateKey): void {
    const file = this.files.get(`${this.baseUrl}/${path}`)
    if (!file) throw new Error(`No fixture document at ${path}`)
    const signature = signBytes(null, file.bytes, key)
    this.write(`${path}.sig`, Buffer.from(signature.toString('base64')))
  }

  bytes(path: string): Buffer {
    const file = this.files.get(`${this.baseUrl}/${path}`)
    if (!file) throw new Error(`No fixture file at ${path}`)
    return file.bytes
  }

  setJson(path: string, value: unknown): void {
    this.writeJson(path, value)
  }

  ref(path: string): RegistryDocumentRef {
    return { url: `${this.baseUrl}/${path}`, sha256: sha256Hex(this.bytes(path)) }
  }
}

export function publishRegistry(
  fixture: RegistryFixture,
  packages: readonly FixturePackage[],
  options: PublishOptions = {}
): RegistryMasterIndex {
  const groups = groupPackages(packages)
  const core: Record<string, RegistryDocumentRef> = {}
  const providers = new Map<string, Map<RegistrySection, Record<string, RegistryDocumentRef>>>()

  for (const group of groups) {
    const packageRef = publishPackage(fixture, group)
    if (group.section === 'core') {
      core[group.product] = packageRef
      continue
    }
    const provider = group.provider!
    const sections =
      providers.get(provider) ?? new Map<RegistrySection, Record<string, RegistryDocumentRef>>()
    const sectionPackages = sections.get(group.section) ?? {}
    sectionPackages[group.product] = packageRef
    sections.set(group.section, sectionPackages)
    providers.set(provider, sections)
  }

  const masterSections: Partial<Record<RegistrySection, RegistryDocumentRef>> = {}
  if (!options.masterSections || options.masterSections.includes('core')) {
    masterSections.core = fixture.writeDocument(
      'core/index.json',
      {
        schemaVersion: REGISTRY_SCHEMA_VERSION,
        section: 'core',
        packages: core,
      } satisfies RegistrySectionIndex,
      { sign: options.signCore !== false }
    )
  }

  for (const [providerId, sections] of providers) {
    const providerSections: Partial<Record<RegistrySection, RegistryDocumentRef>> = {}
    for (const [section, sectionPackages] of sections) {
      providerSections[section] = fixture.writeDocument(
        `providers/${providerId}/${section}/index.json`,
        {
          schemaVersion: REGISTRY_SCHEMA_VERSION,
          section,
          provider: providerId,
          packages: sectionPackages,
        } satisfies RegistrySectionIndex
      )
    }
    const providerRef = fixture.writeDocument(`providers/${providerId}/index.json`, {
      schemaVersion: REGISTRY_SCHEMA_VERSION,
      provider: { id: providerId, name: title(providerId) },
      sections: providerSections,
    } satisfies RegistryProviderIndex)

    for (const section of sections.keys()) {
      if (options.masterSections && !options.masterSections.includes(section)) continue
      const existing = fixture.files.has(`${fixture.baseUrl}/${section}/index.json`)
        ? masterSections[section]
        : undefined
      const providerMap = existing ? providerIndexSection(fixture, section) : {}
      providerMap[providerId] = providerRef
      masterSections[section] = fixture.writeDocument(`${section}/index.json`, {
        schemaVersion: REGISTRY_SCHEMA_VERSION,
        section,
        providers: providerMap,
      } satisfies RegistrySectionIndex)
    }
  }

  const master = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    sections: masterSections,
  } satisfies RegistryMasterIndex
  fixture.writeDocument('index.json', master, { sign: options.signMaster !== false })
  return master
}

function publishPackage(fixture: RegistryFixture, group: FixturePackage): RegistryDocumentRef {
  const version = group.version ?? '1.0.0'
  const directory = packageDirectory(group)
  const manifestPath = `${directory}/index.json`
  const versionPath = `${directory}/${version}.json`
  const artifacts: Record<string, RegistryArtifact> = {}
  for (const [target, content] of Object.entries(group.artifacts ?? {})) {
    const file = fixture.writeFile(`${directory}/${version}/${target}`, content)
    artifacts[target] = {
      url: relativeUrl(versionPath, file.url),
      sha256: file.sha256,
      size: Buffer.byteLength(content),
    }
  }

  const themes: RegistryThemeFile[] = (group.themes ?? []).map((theme) => {
    const file = fixture.writeFile(`${directory}/${version}/themes/${theme.file}`, theme.content)
    return {
      file: relativeUrl(versionPath, file.url),
      sha256: file.sha256,
      ...(theme.id ? { id: theme.id } : {}),
      ...(theme.name ? { name: theme.name } : {}),
      ...(theme.variant ? { variant: theme.variant } : {}),
    }
  })

  const plugins: RegistryPluginEntry[] = (group.plugins ?? []).map((plugin) => {
    const file = fixture.writeFile(
      `${directory}/${version}/plugins/${plugin.id}.js`,
      plugin.content
    )
    return {
      id: plugin.id,
      ...(plugin.name ? { name: plugin.name } : {}),
      ...(plugin.target ? { target: plugin.target } : {}),
      url: relativeUrl(versionPath, file.url),
      sha256: file.sha256,
      size: Buffer.byteLength(plugin.content),
    }
  })

  let install: RegistryInstallScript | undefined
  if (group.install) {
    const file = fixture.writeFile(`${directory}/${version}/install.sh`, group.install)
    install = {
      url: relativeUrl(versionPath, file.url),
      sha256: file.sha256,
      size: Buffer.byteLength(group.install),
    }
  }

  const versionManifest: RegistryVersionManifest = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section: group.section,
    ...(group.provider ? { provider: group.provider } : {}),
    product: group.product,
    version,
    publishedAt: '2026-12-01T00:00:00.000Z',
    ...(Object.keys(artifacts).length > 0 ? { artifacts } : {}),
    ...(themes.length > 0 ? { themes } : {}),
    ...(plugins.length > 0 ? { plugins } : {}),
    ...(install ? { install } : {}),
  }
  const versionRef = fixture.writeDocument(versionPath, versionManifest)
  const packageManifest: RegistryPackageManifest = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section: group.section,
    ...(group.provider ? { provider: group.provider } : {}),
    product: group.product,
    name: group.name ?? title(group.product),
    ...(group.description ? { description: group.description } : {}),
    ...(group.latest ? { latest: group.latest } : {}),
    versions: { [version]: versionRef },
  }
  return fixture.writeDocument(manifestPath, packageManifest)
}

function groupPackages(packages: readonly FixturePackage[]): FixturePackage[] {
  const seen = new Set<string>()
  const groups: FixturePackage[] = []
  for (const entry of packages) {
    const key = `${entry.provider ?? ''}/${entry.section}/${entry.product}`
    if (seen.has(key)) throw new Error(`Duplicate fixture package ${key}`)
    seen.add(key)
    groups.push(entry)
  }
  return groups
}

function packageDirectory(group: FixturePackage): string {
  if (group.section === 'core') return `core/${group.product}`
  return `providers/${group.provider}/${group.section}/${group.product}`
}

function relativeUrl(parent: string, child: string): string {
  return posix.relative(posix.dirname(parent), child)
}

function providerIndexSection(
  fixture: RegistryFixture,
  section: RegistrySection
): Record<string, RegistryDocumentRef> {
  const value = JSON.parse(fixture.bytes(`${section}/index.json`).toString('utf8')) as {
    providers?: Record<string, RegistryDocumentRef>
  }
  return value.providers ?? {}
}

function title(value: string): string {
  return value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}
