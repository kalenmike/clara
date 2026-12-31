#!/usr/bin/env node
import { createPrivateKey, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { officialRegistryUrl } from '@clara/registry'
import { buildRegistry } from './build.ts'
import { checkRegistry } from './check.ts'
import { configureDevRegistrySource, ensureDevSigningKey, readDevSigningKey } from './dev-key.ts'
import { buildDevStore } from './dev-store.ts'
import { createFixtureReleaseHistory } from './fixtures.ts'
import { assembleReleaseHistory } from './history.ts'
import { buildLocalRegistry } from './local.ts'
import { publicKeyBase64 } from './write.ts'
import {
  ADAPTER_TAG_PREFIX,
  DESKTOP_TAG_PREFIX,
  TUI_TAG_PREFIX,
  adapterTagPrefix,
  fetchRelease,
  fetchReleases,
  githubToken,
  isStableReleaseTag,
  isStableVersion,
  versionFromAdapterTag,
  versionFromTag,
  type GitHubOptions,
} from './releases.ts'
import { serveRegistry } from './serve.ts'
import { loadThemes } from './themes.ts'
import type { Release, ReleaseHistory } from './types.ts'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = resolve(APP_ROOT, '../..')

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  const args = parseArgs(rest)
  if (!command || command === 'help' || args.help) {
    printHelp()
    return
  }
  switch (command) {
    case 'build':
      if (args.local) await runLocal(args, false)
      else await runBuild(args)
      return
    case 'dev':
      await runLocal(args, true)
      return
    case 'dev-store':
      runDevStore(args)
      return
    case 'check':
      runCheck(args)
      return
    case 'serve':
      runServe(args)
      return
    default:
      throw new Error(`Unknown command ${command}. Run with --help.`)
  }
}

async function runBuild(args: Args): Promise<void> {
  const outDir = pathArg(args.out, resolve(APP_ROOT, 'dist'))
  const baseUrl = stringArg(args['base-url']) ?? officialRegistryUrl()
  const repo = stringArg(args.repo) ?? process.env.GITHUB_REPOSITORY?.trim() ?? 'kalenmike/clara'
  const apiUrl =
    stringArg(args['api-url']) ?? process.env.GITHUB_API_URL?.trim() ?? 'https://api.github.com'
  const token = githubToken()
  const fixtures = Boolean(args.fixtures)
  const unsigned = Boolean(args.unsigned)

  let history: ReleaseHistory
  let key: KeyObject | undefined
  if (fixtures) {
    history = assembleReleaseHistory(createFixtureReleaseHistory())
    key = readSigningKey() ?? generateKeyPairSync('ed25519').privateKey
  } else {
    history = await discoverReleaseHistory(args, { repo, apiUrl, token })
    key = readSigningKey()
    if (!key && !unsigned) {
      throw new Error(
        'Set CLARA_RELEASE_SIGNING_KEY to an Ed25519 private key, or pass --unsigned.'
      )
    }
  }

  const result = buildRegistry({
    outDir,
    baseUrl,
    core: history.core,
    desktop: history.desktop,
    tui: history.tui,
    adapters: history.adapters,
    themes: loadThemes(pathArg(args.themes, resolve(APP_ROOT, 'themes/clara'))),
    ...(key ? { signingKey: key } : {}),
    allowUnsigned: unsigned || fixtures,
    full: true,
    templatesDir: resolve(APP_ROOT, 'templates'),
  })
  const versionCount = result.packages.reduce(
    (total, entry) => total + (entry.versions?.length ?? 1),
    0
  )
  console.log(
    `Registered ${result.packages.length} packages, ${versionCount} versions (core ${result.coreVersion ?? 'none'}) in ${outDir}`
  )
}

async function discoverReleaseHistory(args: Args, options: GitHubOptions): Promise<ReleaseHistory> {
  const coreTag = stableTagOverride(args['cli-tag'], '--cli-tag', versionFromTag)
  const desktopTag = stableTagOverride(args['desktop-tag'], '--desktop-tag', versionFromTag)
  const tuiTag = stableTagOverride(args['tui-tag'], '--tui-tag', versionFromTag)
  const adapterTag = stableTagOverride(args['adapter-tag'], '--adapter-tag', versionFromTag)

  const [core, desktop, tui] = await Promise.all([
    channelReleases(options, coreTag, versionFromTag),
    channelReleases(options, desktopTag, versionFromTag, DESKTOP_TAG_PREFIX),
    channelReleases(options, tuiTag, versionFromTag, TUI_TAG_PREFIX),
  ])

  if (adapterTag) {
    return assembleReleaseHistory({
      core,
      desktop,
      tui,
      legacyAdapters: [await fetchRelease({ ...options, tag: adapterTag })],
    })
  }

  const [opencode, claude, pi, antigravity, codex, legacyAdapters] = await Promise.all([
    channelReleases(
      options,
      undefined,
      (tag) => versionFromAdapterTag('opencode', tag),
      adapterTagPrefix('opencode')
    ),
    channelReleases(
      options,
      undefined,
      (tag) => versionFromAdapterTag('claude', tag),
      adapterTagPrefix('claude')
    ),
    channelReleases(
      options,
      undefined,
      (tag) => versionFromAdapterTag('pi', tag),
      adapterTagPrefix('pi')
    ),
    channelReleases(
      options,
      undefined,
      (tag) => versionFromAdapterTag('antigravity', tag),
      adapterTagPrefix('antigravity')
    ),
    channelReleases(
      options,
      undefined,
      (tag) => versionFromAdapterTag('codex', tag),
      adapterTagPrefix('codex')
    ),
    channelReleases(options, undefined, versionFromTag, ADAPTER_TAG_PREFIX),
  ])
  return assembleReleaseHistory({
    core,
    desktop,
    tui,
    adapters: { opencode, claude, pi, antigravity, codex },
    legacyAdapters,
  })
}

async function channelReleases(
  options: GitHubOptions,
  tag: string | undefined,
  versionOf: (tag: string) => string | undefined,
  prefix?: string
): Promise<Release[]> {
  if (tag) return [await fetchRelease({ ...options, tag })]
  const releases = await fetchReleases({
    ...options,
    ...(prefix !== undefined ? { prefix } : {}),
  })
  return releases.filter((release) => isStableReleaseTag(release.tag, versionOf))
}

function stableTagOverride(
  value: unknown,
  flag: string,
  versionOf: (tag: string) => string | undefined
): string | undefined {
  const tag = tagOverride(value)
  if (!tag) return undefined
  const version = versionOf(tag)
  if (version !== undefined && isStableVersion(version)) return tag
  const detail = version ? `resolves to prerelease ${version}` : 'does not resolve to a version'
  throw new Error(
    `Official registry only publishes stable versions; ${flag} ${tag} ${detail}. Use a stable release tag or a local dev store.`
  )
}

function tagOverride(value: unknown): string | undefined {
  const tag = stringArg(value)
  return tag && tag !== 'latest' ? tag : undefined
}

async function runLocal(args: Args, serve: boolean): Promise<void> {
  const host = stringArg(args.host) ?? '127.0.0.1'
  const port = numberArg(args.port, 8799)
  const baseUrl = `http://${host}:${port}/v1`
  const outDir = pathArg(args.out, resolve(APP_ROOT, 'dist/dev'))
  const result = buildLocalRegistry({
    adaptersDir: pathArg(args.adapters, resolve(REPO_ROOT, 'dist/adapters')),
    themesDir: pathArg(args.themes, resolve(APP_ROOT, 'themes/clara')),
    templatesDir: resolve(APP_ROOT, 'templates'),
    outDir,
    baseUrl,
  })
  for (const [kind, version] of Object.entries(result.adapterVersions)) {
    console.log(`Local ${kind} adapter ${version}`)
  }
  console.log(`Local registry: ${outDir} (${result.themeCount} themes, unsigned)`)
  if (serve && !args['build-only']) serveRegistry({ dir: outDir, host, port })
}

function runDevStore(args: Args): void {
  const input = stringArg(args.input)
  if (!input) throw new Error('dev-store requires --input <jsonPath>.')
  const outDir = pathArg(args.out, resolve(APP_ROOT, '../../dist/dev-registry'))
  const baseUrl = stringArg(args['base-url']) ?? 'http://127.0.0.1:8799/v1'
  const themesDir = pathArg(args.themes, resolve(APP_ROOT, 'themes/clara'))
  const signingKeyPath = stringArg(args['signing-key'])
  const useDevKey = Boolean(args['dev-key'])
  const configureDev = Boolean(args['configure-dev'])
  if (signingKeyPath && useDevKey) {
    throw new Error('dev-store accepts either --signing-key or --dev-key, not both.')
  }
  if (configureDev && !signingKeyPath && !useDevKey) {
    throw new Error('dev-store --configure-dev requires --dev-key or --signing-key.')
  }

  let signingKey: KeyObject | undefined
  let publicKey: string | undefined
  if (useDevKey) {
    const ensured = ensureDevSigningKey()
    signingKey = ensured.key
    publicKey = ensured.publicKey
  } else if (signingKeyPath) {
    signingKey = readDevSigningKey(resolve(process.cwd(), signingKeyPath))
    publicKey = publicKeyBase64(signingKey)
  }

  const result = buildDevStore({
    inputPath: resolve(process.cwd(), input),
    outDir,
    baseUrl,
    themesDir,
    templatesDir: resolve(APP_ROOT, 'templates'),
    ...(signingKey ? { signingKey } : {}),
  })
  if (configureDev) {
    if (!publicKey) throw new Error('Signing is required to configure the dev source.')
    const configured = configureDevRegistrySource({ publicKey })
    console.log(`Updated dev source public key in ${configured.path}`)
  }
  const versionCount = result.result.packages.reduce(
    (total, entry) => total + (entry.versions?.length ?? 1),
    0
  )
  console.log(
    `Dev store: ${result.outDir} (${result.result.packages.length} packages, ${versionCount} versions, ${result.themeCount} themes, ${result.signed ? 'signed' : 'unsigned'})`
  )
}

function runCheck(args: Args): void {
  const dir = pathArg(args.dir, resolve(APP_ROOT, 'dist'))
  const result = checkRegistry({
    dir,
    local: Boolean(args.local),
    ...(stringArg(args['base-url']) ? { baseUrl: stringArg(args['base-url'])! } : {}),
  })
  if (result.problems.length > 0) {
    for (const problem of result.problems) console.error(`- ${problem}`)
    throw new Error(`registry check failed with ${result.problems.length} problem(s)`)
  }
  console.log(
    `Registry OK: ${result.packageCount} packages, ${result.versionCount} versions in ${dir}`
  )
}

function runServe(args: Args): void {
  const host = stringArg(args.host) ?? '127.0.0.1'
  const port = numberArg(args.port, 8799)
  const publicUrl = stringArg(args['public-url'])
  serveRegistry({
    dir: pathArg(args.dir, resolve(APP_ROOT, 'dist')),
    host,
    port,
    ...(publicUrl ? { publicUrl } : {}),
  })
}

function readSigningKey(): KeyObject | undefined {
  const value = process.env.CLARA_RELEASE_SIGNING_KEY?.trim()
  if (!value) return undefined
  let key: KeyObject
  try {
    key = createPrivateKey(value)
  } catch (cause) {
    throw new Error(`CLARA_RELEASE_SIGNING_KEY is not a valid private key: ${message(cause)}`, {
      cause,
    })
  }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('CLARA_RELEASE_SIGNING_KEY must be an Ed25519 private key.')
  }
  return key
}

type Args = Record<string, string | boolean>

function parseArgs(argv: readonly string[]): Args {
  const values: Args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!
    if (!arg.startsWith('--')) continue
    const [name, inline] = arg.slice(2).split('=', 2)
    if (!name) continue
    if (inline !== undefined) {
      values[name] = inline
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith('--')) {
      values[name] = next
      index += 1
    } else {
      values[name] = true
    }
  }
  return values
}

function stringArg(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  return value.trim()
}

function pathArg(value: unknown, fallback: string): string {
  return resolve(process.cwd(), stringArg(value) ?? fallback)
}

function numberArg(value: unknown, fallback: number): number {
  const text = stringArg(value)
  if (!text) return fallback
  const parsed = Number(text)
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65_535) {
    throw new Error(`Invalid port: ${text}`)
  }
  return parsed
}

function printHelp(): void {
  console.log(`Clara registry

  registry build [--fixtures] [--out dist] [--repo owner/repo] [--base-url url]
                 [--cli-tag tag] [--desktop-tag tag] [--tui-tag tag]
                 [--adapter-tag tag] [--unsigned]
  registry check [--dir dist] [--local] [--base-url url]
  registry dev   [--adapters dist/adapters] [--themes themes/clara] [--out dist/dev]
                 [--host 127.0.0.1] [--port 8799] [--build-only]
  registry dev-store --input <jsonPath> [--out ../../dist/dev-registry]
                     [--base-url http://127.0.0.1:8799/v1] [--themes themes/clara]
                     [--signing-key <pem> | --dev-key] [--configure-dev]
  registry serve [--dir dist] [--host 127.0.0.1] [--port 8799] [--public-url <url>]

Without tag overrides, every published stable release is discovered and its
full history is published; prereleases are excluded from the official registry.
A supplied tag (other than latest) pins one channel and must name a stable
version; --adapter-tag pins the legacy adapters-v* bundle for every kind.

Set CLARA_RELEASE_SIGNING_KEY for a signed deployment. --fixtures builds a
deterministic signed registry with no network access. dev-store keeps the
latest test release per channel and preserves channels not supplied; --dev-key
creates or reuses the local dev signing key and --configure-dev updates the
public key of the existing dev source in the shared config (requires an
existing "dev" registry source). serve --public-url advertises that URL instead
of the listener address.
`)
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

main().catch((cause) => {
  console.error(`registry: ${message(cause)}`)
  process.exit(1)
})
