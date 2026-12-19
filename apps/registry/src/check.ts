import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import {
  REGISTRY_SECTIONS,
  assertSafeRelativeFile,
  allowsInsecureHttpHost,
  isProviderSection,
  isValidPublicKey,
  officialRegistryUrl,
  parseRegistryMasterIndex,
  parseRegistryPackageManifest,
  parseRegistryProviderIndex,
  parseRegistrySectionIndex,
  parseRegistryVersionManifest,
  resolveDownloadUrl,
  verifyDetachedSignature,
  verifySha256,
  type RegistryArtifact,
  type RegistryDocumentRef,
  type RegistrySection,
  type RegistryVersionManifest,
} from '@clara/registry'
import { parseThemeFile } from '@clara/theme'
import { parseInstallerProjection } from './installers.ts'
import { ADAPTER_TARGETS, CLI_PLATFORMS } from './releases.ts'
import { requiredDesktopTargets } from './materials.ts'
import { isImmutable } from './site.ts'

export type CheckOptions = {
  dir: string
  local?: boolean
  baseUrl?: string
}

export type CheckResult = {
  problems: string[]
  packageCount: number
  versionCount: number
}

/** Validate layout, hash chain, signatures, and installers. */
export function checkRegistry(options: CheckOptions): CheckResult {
  const checker = new RegistryChecker(options)
  checker.run()
  return {
    problems: checker.problems,
    packageCount: checker.packageCount,
    versionCount: checker.versionCount,
  }
}

class RegistryChecker {
  readonly problems: string[] = []
  readonly dir: string
  readonly local: boolean
  readonly baseUrl: string
  readonly v1: string
  packageCount = 0
  versionCount = 0
  publicKey?: string
  coreVersionRel?: string
  coreVersion?: RegistryVersionManifest

  constructor(options: CheckOptions) {
    this.dir = options.dir
    this.local = options.local ?? false
    this.baseUrl = (options.baseUrl ?? officialRegistryUrl()).replace(/\/+$/, '')
    this.v1 = join(options.dir, 'v1')
  }

  run(): void {
    this.checkRootLayout()
    this.publicKey = this.readPublicKey()
    const masterBytes = this.readFile('index.json')
    if (!masterBytes) return
    const master = this.parse('index.json', masterBytes, parseRegistryMasterIndex)
    if (!master) return
    this.checkSignature('index.json', masterBytes)
    this.checkRequiredSections(master.sections)
    this.checkCore(master.sections.core!)
    for (const section of REGISTRY_SECTIONS) {
      if (section === 'core') continue
      const ref = master.sections[section]
      if (ref) this.checkProviderSection(section, ref)
    }
    this.checkInstallers()
    this.checkHeaders()
    this.checkSite()
  }

  private checkRootLayout(): void {
    for (const file of ['index.html', '_headers', '_redirects']) {
      if (!existsSync(join(this.dir, file))) this.problem(`missing ${file}`)
    }
  }

  private checkRequiredSections(
    sections: Partial<Record<RegistrySection, RegistryDocumentRef>>
  ): void {
    const required: RegistrySection[] = this.local ? ['core'] : [...REGISTRY_SECTIONS]
    for (const section of required) {
      if (!sections[section]) this.problem(`master index is missing ${section}`)
    }
    if (!sections.core) this.problem('master index must include core')
  }

  private checkCore(ref: RegistryDocumentRef): void {
    const sectionIndex = this.readSection('core', ref, 'index.json')
    if (!sectionIndex) return
    for (const [product, packageRef] of Object.entries(sectionIndex.packages ?? {})) {
      this.checkPackage('core', undefined, product, packageRef)
    }
    if (!this.local && !sectionIndex.packages?.clara) {
      this.problem('core section is missing the clara package')
    }
  }

  private checkProviderSection(section: RegistrySection, ref: RegistryDocumentRef): void {
    const sectionIndex = this.readSection(section, ref, 'index.json')
    if (!sectionIndex) return
    for (const [provider, providerRef] of Object.entries(sectionIndex.providers ?? {})) {
      if (provider !== 'clara') {
        this.problem(`${section}/index.json publishes unexpected provider ${provider}`)
        continue
      }
      this.checkProvider(section, providerRef)
    }
    if (!sectionIndex.providers?.clara) this.problem(`${section}/index.json has no clara provider`)
  }

  private checkProvider(section: RegistrySection, ref: RegistryDocumentRef): void {
    const rel = this.resolveDocument(section + '/index.json', ref)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, ref)) return
    const provider = this.parse(rel, bytes, parseRegistryProviderIndex)
    if (!provider) return
    if (provider.provider.id !== 'clara') this.problem(`${rel} provider is not clara`)
    if (provider.provider.name !== 'Clara') this.problem(`${rel} provider name is not Clara`)
    if (
      this.publicKey &&
      provider.provider.publicKey &&
      provider.provider.publicKey !== this.publicKey
    ) {
      this.problem(`${rel} provider public key does not match public-key.txt`)
    }
    const required = this.local ? [] : (['interfaces', 'adapters', 'plugins', 'themes'] as const)
    for (const requiredSection of required) {
      if (!provider.sections[requiredSection]) {
        this.problem(`${rel} is missing ${requiredSection}`)
      }
    }
    for (const [providerSection, listRef] of Object.entries(provider.sections)) {
      if (!isProviderSection(providerSection)) continue
      if (providerSection === section) {
        this.checkProviderList(providerSection, listRef)
      }
    }
  }

  private checkProviderList(section: RegistrySection, ref: RegistryDocumentRef): void {
    const parent = `providers/clara/index.json`
    const rel = this.resolveDocument(parent, ref)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, ref)) return
    const list = this.parse(rel, bytes, (value) => parseRegistrySectionIndex(value, section))
    if (!list) return
    if (list.provider !== 'clara') this.problem(`${rel} has the wrong provider`)
    for (const [product, packageRef] of Object.entries(list.packages ?? {})) {
      this.checkPackage(section, 'clara', product, packageRef)
    }
  }

  private checkPackage(
    section: RegistrySection,
    provider: string | undefined,
    product: string,
    ref: RegistryDocumentRef
  ): void {
    const parent = section === 'core' ? 'core/index.json' : `providers/clara/${section}/index.json`
    const rel = this.resolveDocument(parent, ref)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, ref)) return
    const manifest = this.parse(rel, bytes, parseRegistryPackageManifest)
    if (!manifest) return
    this.packageCount += 1
    if (manifest.section !== section) this.problem(`${rel} section is ${manifest.section}`)
    if (manifest.provider !== provider)
      this.problem(`${rel} provider is not ${provider ?? 'absent'}`)
    if (manifest.product !== product) this.problem(`${rel} product is ${manifest.product}`)
    const versions = Object.keys(manifest.versions)
    if (versions.length === 0) this.problem(`${rel} lists no versions`)
    if (manifest.latest && !manifest.versions[manifest.latest]) {
      this.problem(`${rel} latest ${manifest.latest} is not listed`)
    }
    const latest = manifest.latest ?? versions[0]
    for (const version of versions) {
      this.checkVersion(
        rel,
        manifest.versions[version]!,
        section,
        provider,
        product,
        version,
        version === latest
      )
    }
  }

  private checkVersion(
    packageRel: string,
    ref: RegistryDocumentRef,
    section: RegistrySection,
    provider: string | undefined,
    product: string,
    version: string,
    latest: boolean
  ): void {
    const rel = this.resolveDocument(packageRel, ref)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, ref)) return
    const manifest = this.parse(rel, bytes, parseRegistryVersionManifest)
    if (!manifest) return
    this.versionCount += 1
    if (manifest.section !== section) this.problem(`${rel} section is ${manifest.section}`)
    if (manifest.provider !== provider)
      this.problem(`${rel} provider is not ${provider ?? 'absent'}`)
    if (manifest.product !== product) this.problem(`${rel} product is ${manifest.product}`)
    if (manifest.version !== version) this.problem(`${rel} version is ${manifest.version}`)

    this.checkTargets(rel, manifest, section, product)
    for (const artifact of Object.values(manifest.artifacts ?? {})) {
      this.checkArtifact(rel, artifact)
    }
    for (const theme of manifest.themes ?? []) this.checkThemeFile(rel, theme)
    for (const plugin of manifest.plugins ?? []) this.checkPluginFile(rel, plugin)
    if (manifest.install) this.checkInstallRef(rel, manifest.install)

    if (section === 'core' && product === 'clara' && latest) {
      this.coreVersionRel = rel
      this.coreVersion = manifest
    }
  }

  private checkTargets(
    rel: string,
    manifest: RegistryVersionManifest,
    section: RegistrySection,
    product: string
  ): void {
    if (this.local) {
      if (
        (section === 'core' || section === 'interfaces' || section === 'adapters') &&
        Object.keys(manifest.artifacts ?? {}).length === 0
      ) {
        const label = section === 'adapters' ? 'adapter' : section
        this.problem(`${rel} has no ${label} artifacts`)
      }
      return
    }
    const required =
      section === 'core' && product === 'clara'
        ? [...CLI_PLATFORMS]
        : section === 'interfaces' && product === 'desktop'
          ? requiredDesktopTargets()
          : section === 'interfaces' && product === 'tui'
            ? [...CLI_PLATFORMS]
            : section === 'adapters'
              ? [...ADAPTER_TARGETS]
              : []
    for (const target of required) {
      if (!manifest.artifacts?.[target]) this.problem(`${rel} is missing ${target}`)
    }
  }

  private checkArtifact(parentRel: string, artifact: RegistryArtifact): void {
    let resolved: URL
    try {
      resolved = new URL(artifact.url, `https://registry.invalid/v1/${parentRel}`)
      if (
        resolved.protocol !== 'https:' &&
        !(this.local && resolved.protocol === 'http:' && allowsInsecureHttpHost(resolved.hostname))
      ) {
        this.problem(`${parentRel} artifact ${artifact.url} is not HTTPS`)
      }
    } catch {
      this.problem(`${parentRel} artifact URL is invalid: ${artifact.url}`)
      return
    }
    if (!this.local) return
    const rel = this.localArtifactRel(resolved)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, artifact)) return
    if (artifact.size !== bytes.length) {
      this.problem(`${rel} size does not match the manifest`)
    }
  }

  private localArtifactRel(url: URL): string | undefined {
    let pathname: string
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      this.problem(`artifact URL ${url.toString()} has an invalid path`)
      return undefined
    }
    const marker = '/v1/artifacts/'
    const index = pathname.indexOf(marker)
    if (index < 0) return undefined
    const rel = `artifacts/${pathname.slice(index + marker.length)}`
    try {
      assertSafeRelativeFile(rel, 'local artifact path')
    } catch (cause) {
      this.problem(`${url.toString()} artifact path is invalid: ${errorMessage(cause)}`)
      return undefined
    }
    return rel
  }

  private checkThemeFile(
    parentRel: string,
    theme: { file: string; sha256: string; id?: string }
  ): void {
    const rel = this.resolveFile(parentRel, theme.file)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, theme)) return
    try {
      const parsed = parseThemeFile(JSON.parse(bytes.toString('utf8')), {
        checkBrowserSupport: false,
      })
      if (!parsed.ok) {
        const detail = parsed.errors.map((error) => `${error.path} ${error.message}`).join('; ')
        this.problem(`${rel} is not a valid theme: ${detail}`)
      }
    } catch {
      this.problem(`${rel} is not valid JSON`)
    }
  }

  private checkPluginFile(
    parentRel: string,
    plugin: { url: string; sha256: string; size?: number }
  ): void {
    const rel = this.resolveFile(parentRel, plugin.url)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, plugin)) return
    if (plugin.size !== undefined && plugin.size !== bytes.length) {
      this.problem(`${rel} size does not match the manifest`)
    }
  }

  private checkInstallRef(
    parentRel: string,
    install: { url: string; sha256: string; size?: number }
  ): void {
    const rel = this.resolveFile(parentRel, install.url)
    if (!rel) return
    const bytes = this.readFile(rel)
    if (!bytes) return
    if (!this.verifyHash(rel, bytes, install)) return
    if (install.size !== undefined && install.size !== bytes.length) {
      this.problem(`${rel} size does not match the manifest`)
    }
  }

  private checkInstallers(): void {
    if (this.local) return
    const projectionBytes = this.readFile('core/install.json')
    const signature = this.readText('core/install.json.sig')
    if (!projectionBytes) {
      this.problem('missing core/install.json')
      return
    }
    if (!this.publicKey) return
    if (!signature) {
      this.problem('missing core/install.json.sig')
      return
    }
    try {
      if (!verifyDetachedSignature(projectionBytes, signature, this.publicKey)) {
        this.problem('core/install.json signature did not match')
      }
    } catch (cause) {
      this.problem(`core/install.json signature is invalid: ${errorMessage(cause)}`)
    }
    let projection
    try {
      projection = parseInstallerProjection(JSON.parse(projectionBytes.toString('utf8')))
    } catch (cause) {
      this.problem(errorMessage(cause))
      return
    }
    if (!this.coreVersion || !this.coreVersionRel) {
      this.problem('installer projection has no core version manifest to compare')
      return
    }
    if (projection.version !== this.coreVersion.version) {
      this.problem('installer projection version does not match the core manifest')
    }
    if (!sameArtifacts(projection.artifacts, this.coreVersion.artifacts ?? {})) {
      this.problem('installer projection artifacts do not match the core manifest')
    }
    for (const target of CLI_PLATFORMS) {
      if (!projection.artifacts[target]) this.problem(`installer projection is missing ${target}`)
    }
    this.checkInstallerSubstitution('install', true)
    this.checkInstallerSubstitution('install.ps1', false)
    if (this.coreVersion.install) {
      const rel = this.resolveFile(this.coreVersionRel, this.coreVersion.install.url)
      if (rel !== 'install') this.problem('core version install does not reference v1/install')
    } else {
      this.problem('core version manifest has no install script')
    }
  }

  private checkInstallerSubstitution(rel: string, shell: boolean): void {
    const text = this.readText(rel)
    if (!text) {
      this.problem(`missing ${rel}`)
      return
    }
    const leftover = /__CLARA_[A-Z0-9_]+__/.exec(text)
    if (leftover) this.problem(`${rel} left ${leftover[0]} unreplaced`)
    if (this.publicKey && !text.includes(this.publicKey)) {
      this.problem(`${rel} does not embed the release public key`)
    }
    if (!text.includes(this.baseUrl)) this.problem(`${rel} does not embed ${this.baseUrl}`)
    if (!text.includes('core/install.json')) {
      this.problem(`${rel} does not read core/install.json`)
    }
    if (shell && !text.includes('pkeyutl')) this.problem(`${rel} does not verify the signature`)
  }

  private checkHeaders(): void {
    const headers = this.readSite('_headers')
    if (!headers) {
      this.problem('missing _headers')
      return
    }
    for (const rel of ['index.json', 'core/index.json']) {
      this.expectHeader(headers, 'v1/' + rel, 'Cache-Control: no-cache')
      this.expectHeader(headers, 'v1/' + rel, 'Content-Type: application/json')
    }
    if (this.coreVersionRel) {
      this.expectHeader(headers, 'v1/' + this.coreVersionRel, 'immutable')
      this.expectHeader(headers, 'v1/' + this.coreVersionRel, 'Content-Type: application/json')
      if (!isImmutable(this.coreVersionRel)) this.problem('core version manifest is not immutable')
    }
    if (!this.local) {
      this.expectHeader(headers, 'v1/core/install.json', 'Cache-Control: no-cache')
      this.expectHeader(headers, 'v1/core/install.json', 'Content-Type: application/json')
      this.expectHeader(headers, 'v1/install', 'Cache-Control: no-cache')
      this.expectHeader(headers, 'v1/install.ps1', 'Cache-Control: no-cache')
    }
    const redirects = this.readSite('_redirects')
    if (!redirects) this.problem('missing _redirects')
    else {
      if (/(?:^|\n)\S+\s+\S+\s+200\b/.test(redirects) || redirects.includes('index.html')) {
        this.problem('_redirects contains an SPA fallback')
      }
      if (!/(?:^|\n)\/install\s+\/v1\/install(?:\s|$)/.test(redirects)) {
        this.problem('_redirects does not expose the root /install URL')
      }
      if (!/(?:^|\n)\/install\.ps1\s+\/v1\/install\.ps1(?:\s|$)/.test(redirects)) {
        this.problem('_redirects does not expose the root /install.ps1 URL')
      }
    }
  }

  private checkSite(): void {
    const html = this.readSite('index.html')
    if (!html) {
      this.problem('missing index.html')
      return
    }
    if (/<script\b/i.test(html)) this.problem('index.html must not contain JavaScript')
    const rootUrl = this.baseUrl.replace(/\/v1\/?$/, '')
    if (!this.local && !html.includes(`${rootUrl}/install`)) {
      this.problem('index.html does not show the install command')
    }
    const sections = this.local
      ? ['core', 'adapters', 'themes']
      : ['core', 'interfaces', 'adapters', 'plugins', 'themes']
    const lower = html.toLowerCase()
    for (const section of sections) {
      if (!lower.includes(section)) this.problem(`index.html does not list ${section}`)
    }
  }

  private readSection(section: RegistrySection, ref: RegistryDocumentRef, parentRel: string) {
    const rel = this.resolveDocument(parentRel, ref)
    if (!rel) return undefined
    const bytes = this.readFile(rel)
    if (!bytes) return undefined
    if (!this.verifyHash(rel, bytes, ref)) return undefined
    const parsed = this.parse(rel, bytes, (value) => parseRegistrySectionIndex(value, section))
    if (!parsed) return undefined
    if (parsed.section !== section) this.problem(`${rel} section is ${parsed.section}`)
    if (parsed.section === 'core' && parsed.provider) {
      this.problem(`${rel} must be provider-less`)
    }
    if (section === 'core') this.checkSignature(rel, bytes)
    return parsed
  }

  private resolveDocument(parentRel: string, ref: RegistryDocumentRef): string | undefined {
    const rel = this.resolveRelative(parentRel, ref.url)
    if (!rel) return undefined
    return rel
  }

  private resolveFile(parentRel: string, url: string): string | undefined {
    try {
      resolveDownloadUrl(url, `https://registry.invalid/v1/${parentRel}`)
    } catch {
      // Relative file refs are validated below.
    }
    return this.resolveRelative(parentRel, url)
  }

  private resolveRelative(parentRel: string, url: string): string | undefined {
    if (/^[a-z]+:\/\//i.test(url) || url.startsWith('/')) {
      this.problem(`${parentRel} references a non-relative document ${url}`)
      return undefined
    }
    if (url.includes('?') || url.includes('#')) {
      this.problem(`${parentRel} references ${url} with a query or fragment`)
      return undefined
    }
    const rel = posix.normalize(posix.join(posix.dirname(parentRel), url))
    if (rel === '..' || rel.startsWith('../')) {
      this.problem(`${parentRel} references ${url} outside v1`)
      return undefined
    }
    return rel
  }

  private verifyHash(rel: string, bytes: Uint8Array, expected: { sha256: string }): boolean {
    try {
      verifySha256(bytes, expected.sha256, rel)
      return true
    } catch (cause) {
      this.problem(errorMessage(cause))
      return false
    }
  }

  private readPublicKey(): string | undefined {
    const text = this.readText('public-key.txt')?.trim()
    if (!text) {
      if (!this.local) this.problem('missing public-key.txt')
      return undefined
    }
    if (!isValidPublicKey(text)) {
      this.problem('public-key.txt is not a valid Ed25519 public key')
      return undefined
    }
    return text
  }

  private checkSignature(rel: string, bytes: Uint8Array): void {
    if (!this.publicKey) return
    const signature = this.readText(`${rel}.sig`)
    if (!signature) {
      this.problem(`missing ${rel}.sig`)
      return
    }
    try {
      if (!verifyDetachedSignature(bytes, signature, this.publicKey)) {
        this.problem(`${rel} signature did not match`)
      }
    } catch (cause) {
      this.problem(`${rel} signature is invalid: ${errorMessage(cause)}`)
    }
  }

  private parse<T>(
    rel: string,
    bytes: Uint8Array,
    parser: (value: unknown) => T,
    quiet = false
  ): T | undefined {
    try {
      return parser(JSON.parse(Buffer.from(bytes).toString('utf8')))
    } catch (cause) {
      if (!quiet) this.problem(`${rel}: ${errorMessage(cause)}`)
      return undefined
    }
  }

  private readFile(rel: string): Buffer | undefined {
    const path = join(this.v1, rel)
    if (!existsSync(path)) {
      this.problem(`missing v1/${rel}`)
      return undefined
    }
    try {
      return readFileSync(path)
    } catch (cause) {
      this.problem(`could not read v1/${rel}: ${errorMessage(cause)}`)
      return undefined
    }
  }

  private readText(rel: string): string | undefined {
    return this.readPath(join(this.v1, rel))
  }

  private readSite(rel: string): string | undefined {
    return this.readPath(join(this.dir, rel))
  }

  private readPath(path: string): string | undefined {
    if (!existsSync(path)) return undefined
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return undefined
    }
  }

  private expectHeader(headers: string, path: string, value: string): void {
    const block = headerBlock(headers, '/' + path)
    if (!block.includes(value)) this.problem(`_headers is missing ${value} for /${path}`)
  }

  private problem(message: string): void {
    this.problems.push(message)
  }
}

function headerBlock(headers: string, path: string): string {
  const lines = headers.split('\n')
  const start = lines.indexOf(path)
  if (start < 0) return ''
  const result: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('/')) break
    result.push(line)
  }
  return result.join('\n')
}

function sameArtifacts(left: unknown, right: unknown): boolean {
  return JSON.stringify(sortArtifacts(left)) === JSON.stringify(sortArtifacts(right))
}

function sortArtifacts(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortArtifacts(entry)])
  )
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
