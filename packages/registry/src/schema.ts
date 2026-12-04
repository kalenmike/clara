/**
 * Validation for every registry document. Every parser returns normalized data
 * and throws a `RegistryValidationError` with a field path on bad input.
 */

import {
  isProviderSection,
  isRegistrySection,
  REGISTRY_PRODUCT_ID_PATTERN,
  REGISTRY_SCHEMA_VERSION,
  REGISTRY_SECTIONS,
  REGISTRY_SHA256_PATTERN,
  REGISTRY_TARGET_PATTERN,
  REGISTRY_VERSION_PATTERN,
  type ProviderRegistrySection,
  type RegistryArtifact,
  type RegistryDocumentRef,
  type RegistryInstallScript,
  type RegistryMasterIndex,
  type RegistryPackageManifest,
  type RegistryPluginEntry,
  type RegistryProvider,
  type RegistryProviderIndex,
  type RegistrySection,
  type RegistrySectionIndex,
  type RegistryThemeFile,
  type RegistryVersionManifest,
} from './types.ts'
import { assertSafeRelativeFile, resolveDownloadUrl } from './url.ts'

export class RegistryValidationError extends Error {
  readonly path: string

  constructor(path: string, message: string) {
    super(`${path} ${message}`)
    this.name = 'RegistryValidationError'
    this.path = path
  }
}

const MAX_TEXT = 512
const MAX_URL = 4_096
// eslint-disable-next-line no-control-regex -- control characters are rejected deliberately.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

export function parseRegistryMasterIndex(value: unknown): RegistryMasterIndex {
  const record = expectRecord(value, 'index')
  expectSchemaVersion(record.schemaVersion, 'index.schemaVersion')
  const sections = parseSectionRefs(record.sections, 'index.sections')
  if (!sections.core) throw new RegistryValidationError('index.sections.core', 'is required')
  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    ...optionalField('generatedAt', optionalString(record.generatedAt, 'index.generatedAt')),
    sections,
  }
}

export function parseRegistrySectionIndex(
  value: unknown,
  expected?: RegistrySection
): RegistrySectionIndex {
  const record = expectRecord(value, 'section')
  expectSchemaVersion(record.schemaVersion, 'section.schemaVersion')
  const section = expectSection(record.section, 'section.section')
  if (expected && section !== expected) {
    throw new RegistryValidationError('section.section', `must be "${expected}"`)
  }
  const result: RegistrySectionIndex = {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section,
    ...optionalField('generatedAt', optionalString(record.generatedAt, 'section.generatedAt')),
  }
  const provider =
    record.provider === undefined ? undefined : expectId(record.provider, 'section.provider')
  if (provider) {
    if (section === 'core') {
      throw new RegistryValidationError('section.provider', 'must be absent for core')
    }
    return {
      ...result,
      provider,
      packages: parseIdRefs(record.packages, 'section.packages', 'package'),
    }
  }
  if (section === 'core') {
    result.packages = parseIdRefs(record.packages, 'section.packages', 'package')
    if (record.providers !== undefined) {
      throw new RegistryValidationError('section.providers', 'is only valid outside core')
    }
  } else {
    if (record.packages !== undefined) {
      throw new RegistryValidationError('section.packages', 'needs a provider')
    }
    result.providers = parseIdRefs(record.providers, 'section.providers', 'provider')
  }
  return result
}

export function parseRegistryProviderIndex(value: unknown): RegistryProviderIndex {
  const record = expectRecord(value, 'provider')
  expectSchemaVersion(record.schemaVersion, 'provider.schemaVersion')
  const provider = parseProvider(record.provider, 'provider.provider')
  const sectionsRecord = expectRecord(record.sections, 'provider.sections')
  const sections: Partial<Record<ProviderRegistrySection, RegistryDocumentRef>> = {}
  for (const [key, child] of Object.entries(sectionsRecord)) {
    if (!isProviderSection(key)) {
      throw new RegistryValidationError(`provider.sections.${key}`, 'is not a provider section')
    }
    sections[key] = parseDocumentRef(child, `provider.sections.${key}`)
  }
  return { schemaVersion: REGISTRY_SCHEMA_VERSION, provider, sections }
}

export function parseRegistryPackageManifest(value: unknown): RegistryPackageManifest {
  const record = expectRecord(value, 'package')
  expectSchemaVersion(record.schemaVersion, 'package.schemaVersion')
  const section = expectSection(record.section, 'package.section')
  const provider = parseProviderField(record.provider, section, 'package.provider')
  const product = expectId(record.product, 'package.product')
  const name = expectText(record.name, 'package.name', 128)
  const versionsRecord = expectRecord(record.versions, 'package.versions')
  const versions: Record<string, RegistryDocumentRef> = {}
  for (const [version, ref] of Object.entries(versionsRecord)) {
    if (!REGISTRY_VERSION_PATTERN.test(version)) {
      throw new RegistryValidationError(`package.versions.${version}`, 'is not a valid version')
    }
    versions[version] = parseDocumentRef(ref, `package.versions.${version}`)
  }
  if (Object.keys(versions).length === 0) {
    throw new RegistryValidationError('package.versions', 'must list at least one version')
  }
  const latest = optionalString(record.latest, 'package.latest')
  if (latest !== undefined && !REGISTRY_VERSION_PATTERN.test(latest)) {
    throw new RegistryValidationError('package.latest', 'is not a valid version')
  }
  if (latest !== undefined && !versions[latest]) {
    throw new RegistryValidationError('package.latest', 'must name a listed version')
  }
  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section,
    ...(provider ? { provider } : {}),
    product,
    name,
    ...optionalField('description', optionalString(record.description, 'package.description')),
    ...optionalHomepage(record.homepage),
    ...(latest ? { latest } : {}),
    ...optionalTags(record.tags),
    versions,
  }
}

export function parseRegistryVersionManifest(value: unknown): RegistryVersionManifest {
  const record = expectRecord(value, 'version')
  expectSchemaVersion(record.schemaVersion, 'version.schemaVersion')
  const section = expectSection(record.section, 'version.section')
  const provider = parseProviderField(record.provider, section, 'version.provider')
  const product = expectId(record.product, 'version.product')
  const version = expectText(record.version, 'version.version', 128)
  if (!REGISTRY_VERSION_PATTERN.test(version)) {
    throw new RegistryValidationError('version.version', 'is not a valid version')
  }
  return {
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    section,
    ...(provider ? { provider } : {}),
    product,
    version,
    ...optionalField('publishedAt', optionalString(record.publishedAt, 'version.publishedAt')),
    ...optionalField('name', optionalString(record.name, 'version.name', 128)),
    ...optionalField(
      'description',
      optionalString(record.description, 'version.description', 1_024)
    ),
    ...optionalArtifacts(record.artifacts),
    ...optionalInstall(record.install),
    ...optionalThemes(record.themes),
    ...optionalPlugins(record.plugins),
  }
}

export function parseRegistryDocumentRef(value: unknown, path: string): RegistryDocumentRef {
  const record = expectRecord(value, path)
  return {
    url: parseReference(record.url, `${path}.url`),
    sha256: expectSha256(record.sha256, `${path}.sha256`),
  }
}

const parseDocumentRef = parseRegistryDocumentRef

function parseSectionRefs(
  value: unknown,
  path: string
): Partial<Record<RegistrySection, RegistryDocumentRef>> {
  const record = expectRecord(value, path)
  const refs: Partial<Record<RegistrySection, RegistryDocumentRef>> = {}
  for (const [key, child] of Object.entries(record)) {
    if (!isRegistrySection(key)) {
      throw new RegistryValidationError(`${path}.${key}`, 'is not a registry section')
    }
    refs[key] = parseDocumentRef(child, `${path}.${key}`)
  }
  return refs
}

function parseIdRefs(
  value: unknown,
  path: string,
  label: string
): Record<string, RegistryDocumentRef> {
  const record = expectRecord(value, path)
  const refs: Record<string, RegistryDocumentRef> = {}
  for (const [key, child] of Object.entries(record)) {
    if (!REGISTRY_PRODUCT_ID_PATTERN.test(key)) {
      throw new RegistryValidationError(`${path}.${key}`, `is not a valid ${label} id`)
    }
    refs[key] = parseDocumentRef(child, `${path}.${key}`)
  }
  return refs
}

function parseProviderField(
  value: unknown,
  section: RegistrySection,
  path: string
): string | undefined {
  if (section === 'core') {
    if (value !== undefined) throw new RegistryValidationError(path, 'must be absent for core')
    return undefined
  }
  return expectId(value, path)
}

function parseProvider(value: unknown, path: string): RegistryProvider {
  const record = expectRecord(value, path)
  return {
    id: expectId(record.id, `${path}.id`),
    name: expectText(record.name, `${path}.name`, 128),
    ...optionalHomepage(record.homepage, `${path}.homepage`),
    ...optionalField('publicKey', optionalString(record.publicKey, `${path}.publicKey`, 8_192)),
  }
}

function optionalArtifacts(value: unknown): { artifacts?: Record<string, RegistryArtifact> } {
  if (value === undefined) return {}
  const record = expectRecord(value, 'version.artifacts')
  const artifacts: Record<string, RegistryArtifact> = {}
  for (const [target, child] of Object.entries(record)) {
    if (!REGISTRY_TARGET_PATTERN.test(target)) {
      throw new RegistryValidationError(`version.artifacts.${target}`, 'is not a valid target')
    }
    artifacts[target] = parseArtifact(child, `version.artifacts.${target}`)
  }
  return Object.keys(artifacts).length > 0 ? { artifacts } : {}
}

function parseArtifact(value: unknown, path: string): RegistryArtifact {
  const record = expectRecord(value, path)
  const size = record.size
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
    throw new RegistryValidationError(`${path}.size`, 'must be a positive integer')
  }
  return {
    url: parseReference(record.url, `${path}.url`),
    sha256: expectSha256(record.sha256, `${path}.sha256`),
    size,
  }
}

function optionalInstall(value: unknown): { install?: RegistryInstallScript } {
  if (value === undefined) return {}
  const record = expectRecord(value, 'version.install')
  const size = record.size
  if (size !== undefined && (typeof size !== 'number' || !Number.isInteger(size) || size <= 0)) {
    throw new RegistryValidationError('version.install.size', 'must be a positive integer')
  }
  return {
    install: {
      url: parseReference(record.url, 'version.install.url'),
      sha256: expectSha256(record.sha256, 'version.install.sha256'),
      ...(typeof size === 'number' ? { size } : {}),
    },
  }
}

function optionalThemes(value: unknown): { themes?: RegistryThemeFile[] } {
  if (value === undefined) return {}
  if (!Array.isArray(value)) throw new RegistryValidationError('version.themes', 'must be an array')
  const themes = value.map((entry, index) => parseTheme(entry, `version.themes[${index}]`))
  return themes.length > 0 ? { themes } : {}
}

function parseTheme(value: unknown, path: string): RegistryThemeFile {
  const record = expectRecord(value, path)
  const variant = record.variant
  if (variant !== undefined && variant !== 'light' && variant !== 'dark') {
    throw new RegistryValidationError(`${path}.variant`, 'must be "light" or "dark"')
  }
  let file: string
  try {
    file = assertSafeRelativeFile(expectText(record.file, `${path}.file`, MAX_TEXT), `${path}.file`)
  } catch (cause) {
    throw new RegistryValidationError(`${path}.file`, errorSuffix(cause))
  }
  return {
    file,
    sha256: expectSha256(record.sha256, `${path}.sha256`),
    ...optionalField('id', optionalString(record.id, `${path}.id`, 64)),
    ...optionalField('name', optionalString(record.name, `${path}.name`, 128)),
    ...(variant ? { variant } : {}),
  }
}

function optionalPlugins(value: unknown): { plugins?: RegistryPluginEntry[] } {
  if (value === undefined) return {}
  if (!Array.isArray(value))
    throw new RegistryValidationError('version.plugins', 'must be an array')
  const plugins = value.map((entry, index) => parsePlugin(entry, `version.plugins[${index}]`))
  return plugins.length > 0 ? { plugins } : {}
}

function parsePlugin(value: unknown, path: string): RegistryPluginEntry {
  const record = expectRecord(value, path)
  const size = record.size
  if (size !== undefined && (typeof size !== 'number' || !Number.isInteger(size) || size <= 0)) {
    throw new RegistryValidationError(`${path}.size`, 'must be a positive integer')
  }
  const target = record.target
  if (target !== undefined) {
    if (typeof target !== 'string' || !REGISTRY_TARGET_PATTERN.test(target)) {
      throw new RegistryValidationError(`${path}.target`, 'is not a valid target')
    }
  }
  return {
    id: expectId(record.id, `${path}.id`),
    ...optionalField('name', optionalString(record.name, `${path}.name`, 128)),
    ...(target ? { target } : {}),
    url: parseReference(record.url, `${path}.url`),
    sha256: expectSha256(record.sha256, `${path}.sha256`),
    ...(typeof size === 'number' ? { size } : {}),
  }
}

function parseReference(value: unknown, path: string): string {
  const text = expectText(value, path, MAX_URL)
  try {
    resolveDownloadUrl(text, 'https://registry.invalid/v1/index.json')
    return text
  } catch (cause) {
    throw new RegistryValidationError(path, errorSuffix(cause))
  }
}

function optionalHomepage(value: unknown, path = 'package.homepage'): { homepage?: string } {
  if (value === undefined) return {}
  const text = expectText(value, path, MAX_URL)
  if (!/^https?:\/\//i.test(text)) {
    throw new RegistryValidationError(path, 'must be an HTTP(S) URL')
  }
  return { homepage: text }
}

function optionalTags(value: unknown): { tags?: string[] } {
  if (value === undefined) return {}
  if (!Array.isArray(value)) throw new RegistryValidationError('package.tags', 'must be an array')
  const tags: string[] = []
  for (const [index, tag] of value.entries()) {
    const text = expectText(tag, `package.tags[${index}]`, 64)
    if (!tags.includes(text)) tags.push(text)
  }
  return tags.length > 0 ? { tags } : {}
}

function optionalString(value: unknown, path: string, max = MAX_TEXT): string | undefined {
  return value === undefined ? undefined : expectText(value, path, max)
}

function optionalField<Key extends string>(
  key: Key,
  value: string | undefined
): { [Property in Key]?: string } {
  return (value === undefined ? {} : { [key]: value }) as { [Property in Key]?: string }
}

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new RegistryValidationError(path, 'must be an object')
  }
  return value as Record<string, unknown>
}

function expectSchemaVersion(value: unknown, path: string): void {
  if (value !== REGISTRY_SCHEMA_VERSION) {
    throw new RegistryValidationError(path, `must be ${REGISTRY_SCHEMA_VERSION}`)
  }
}

function expectSection(value: unknown, path: string): RegistrySection {
  if (!isRegistrySection(value)) {
    throw new RegistryValidationError(path, `must be one of ${REGISTRY_SECTIONS.join(', ')}`)
  }
  return value
}

function expectId(value: unknown, path: string): string {
  if (typeof value !== 'string' || !REGISTRY_PRODUCT_ID_PATTERN.test(value)) {
    throw new RegistryValidationError(path, 'must be 1-32 lowercase letters, numbers, or dashes')
  }
  return value
}

function expectText(value: unknown, path: string, max = MAX_TEXT): string {
  if (typeof value !== 'string') throw new RegistryValidationError(path, 'must be a string')
  const text = value.trim()
  if (!text) throw new RegistryValidationError(path, 'must not be empty')
  if (text.length > max)
    throw new RegistryValidationError(path, `must be at most ${max} characters`)
  if (CONTROL_CHARACTERS.test(text)) {
    throw new RegistryValidationError(path, 'must not contain control characters')
  }
  return text
}

function expectSha256(value: unknown, path: string): string {
  if (typeof value !== 'string' || !REGISTRY_SHA256_PATTERN.test(value)) {
    throw new RegistryValidationError(path, 'must be a SHA-256 hex digest')
  }
  return value.toLowerCase()
}

function errorSuffix(cause: unknown): string {
  return cause instanceof Error ? `is invalid: ${cause.message}` : 'is invalid'
}
