import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { KeyObject } from 'node:crypto'
import {
  REGISTRY_SHA256_PATTERN,
  REGISTRY_VERSION_PATTERN,
  resolveDownloadUrl,
  type RegistryArtifact,
} from '@clara/registry'
import type { AdapterKind, ArtifactMap, CoreRelease, InstallerProjection } from './types.ts'
import { publicKeyBase64, type RegistryWriter } from './write.ts'

export const INSTALLER_PLACEHOLDERS = [
  '__CLARA_REGISTRY_BASE_URL__',
  '__CLARA_RELEASE_PUBLIC_KEY__',
] as const

export type InstallerResult = {
  projectionRel: string
  installRel: string
  installPs1Rel: string
}

/**
 * Write the signed installer convenience document and render both installers.
 * The version manifest still owns the authoritative artifact list; `check`
 * compares this projection with it.
 */
export function writeInstallers(
  writer: RegistryWriter,
  core: CoreRelease,
  key: KeyObject,
  options: { baseUrl: string; templatesDir: string; now: Date }
): InstallerResult {
  const projection: InstallerProjection = {
    schemaVersion: 1,
    generatedAt: options.now.toISOString(),
    version: core.version,
    tag: core.tag,
    ...(core.publishedAt ? { publishedAt: core.publishedAt } : {}),
    artifacts: core.artifacts,
  }
  writer.writeJson('core/install.json', projection)
  writer.sign('core/install.json', key)
  writer.write('public-key.txt', `${publicKeyBase64(key)}\n`)

  const publicKey = publicKeyBase64(key)
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const shell = renderTemplate(join(options.templatesDir, 'install.sh'), {
    __CLARA_REGISTRY_BASE_URL__: baseUrl,
    __CLARA_RELEASE_PUBLIC_KEY__: publicKey,
  })
  const powershell = renderTemplate(join(options.templatesDir, 'install.ps1'), {
    __CLARA_REGISTRY_BASE_URL__: baseUrl,
    __CLARA_RELEASE_PUBLIC_KEY__: publicKey,
  })
  writer.write('install', shell, { executable: true })
  writer.write('install.ps1', powershell)

  return {
    projectionRel: 'core/install.json',
    installRel: 'install',
    installPs1Rel: 'install.ps1',
  }
}

export function writeAdapterInstaller(
  writer: RegistryWriter,
  input: {
    kind: AdapterKind
    version: string
    artifacts: ArtifactMap
    baseUrl: string
    templatesDir: string
  }
): string {
  const rel = `providers/clara/adapters/${input.kind}/${input.version}/install.sh`
  const cases = Object.entries(input.artifacts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([target, artifact]) => `  ${target}) url='${artifact.url}'; sha='${artifact.sha256}' ;;`)
    .join('\n')
  const text = renderTemplate(join(input.templatesDir, 'adapter-install.sh'), {
    __KIND__: input.kind,
    __VERSION__: input.version,
    __REGISTRY__: input.baseUrl.replace(/\/+$/, ''),
    __REGISTRY_BASE_URL__: input.baseUrl.replace(/\/+$/, ''),
    __DEFAULT_ARGS__: input.kind === 'opencode' ? '--no-runner' : '',
    __ARTIFACT_CASES__: cases,
  })
  writer.write(rel, text, { executable: true })
  return rel
}

/** Parse and validate the installer projection used by the check command. */
export function parseInstallerProjection(value: unknown): InstallerProjection {
  if (!isRecord(value)) throw new Error('core/install.json must be an object.')
  if (value.schemaVersion !== 1) throw new Error('core/install.json schemaVersion must be 1.')
  const version = requireString(value.version, 'core/install.json version')
  if (!REGISTRY_VERSION_PATTERN.test(version)) {
    throw new Error('core/install.json version is not a valid version.')
  }
  const artifactsRecord = value.artifacts
  if (!isRecord(artifactsRecord) || Object.keys(artifactsRecord).length === 0) {
    throw new Error('core/install.json must list artifacts.')
  }
  const artifacts: ArtifactMap = {}
  for (const [target, entry] of Object.entries(artifactsRecord)) {
    artifacts[target] = parseProjectionArtifact(entry, `core/install.json artifacts.${target}`)
  }
  return {
    schemaVersion: 1,
    ...(typeof value.generatedAt === 'string' ? { generatedAt: value.generatedAt } : {}),
    version,
    ...(typeof value.tag === 'string' ? { tag: value.tag } : {}),
    ...(typeof value.publishedAt === 'string' ? { publishedAt: value.publishedAt } : {}),
    artifacts,
  }
}

export function renderTemplate(path: string, values: Record<string, string>): string {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    throw new Error(`Missing installer template ${path}.`)
  }
  for (const [placeholder, value] of Object.entries(values)) {
    text = text.replaceAll(placeholder, value)
  }
  const leftover =
    /__CLARA_[A-Z0-9_]+__|__ARTIFACT_CASES__|__KIND__|__VERSION__|__REGISTRY__|__DEFAULT_ARGS__/.exec(
      text
    )
  if (leftover) throw new Error(`Installer template ${path} left ${leftover[0]} unreplaced.`)
  return text
}

function parseProjectionArtifact(value: unknown, path: string): RegistryArtifact {
  if (!isRecord(value)) throw new Error(`${path} must be an object.`)
  const url = requireString(value.url, `${path}.url`)
  try {
    resolveDownloadUrl(url, 'https://registry.invalid/v1/core/install.json')
  } catch (cause) {
    throw new Error(`${path}.url is invalid: ${errorMessage(cause)}`, { cause })
  }
  const sha256 = requireString(value.sha256, `${path}.sha256`).toLowerCase()
  if (!REGISTRY_SHA256_PATTERN.test(sha256)) {
    throw new Error(`${path}.sha256 must be a SHA-256 digest.`)
  }
  if (!Number.isInteger(value.size) || (value.size as number) <= 0) {
    throw new Error(`${path}.size must be a positive integer.`)
  }
  return { url, sha256, size: value.size as number }
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${path} must be a string.`)
  return value.trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
