#!/usr/bin/env node
import { createPrivateKey, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from './build.ts'
import { checkRegistry } from './check.ts'
import { createFixtureReleaseHistory, type FixtureReleaseHistory } from './fixtures.ts'
import { buildLocalRegistry } from './local.ts'
import {
  adapterReleaseFromKind,
  adapterReleasesFromLegacy,
  coreReleaseFrom,
  desktopReleaseFrom,
  tuiReleaseFrom,
} from './materials.ts'
import {
  ADAPTER_TAG_PREFIX,
  DESKTOP_TAG_PREFIX,
  fetchLatestReleaseTag,
  fetchRelease,
  githubToken,
  TUI_TAG_PREFIX,
} from './releases.ts'
import { serveRegistry } from './serve.ts'
import { loadThemes } from './themes.ts'
import type {
  AdapterKind,
  AdapterRelease,
  AdapterReleaseHistory,
  CoreRelease,
  DesktopRelease,
  TuiRelease,
} from './types.ts'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = resolve(APP_ROOT, '../..')
const DEFAULT_BASE_URL = 'https://registry.clara.kalenmichael.com/v1'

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
  const baseUrl = stringArg(args['base-url']) ?? DEFAULT_BASE_URL
  const repo = stringArg(args.repo) ?? process.env.GITHUB_REPOSITORY?.trim() ?? 'kalenmike/clara'
  const apiUrl =
    stringArg(args['api-url']) ?? process.env.GITHUB_API_URL?.trim() ?? 'https://api.github.com'
  const token = githubToken()
  const fixtures = Boolean(args.fixtures)
  const unsigned = Boolean(args.unsigned)

  let core: CoreRelease[]
  let desktop: DesktopRelease[]
  let tui: TuiRelease[]
  let adapters: AdapterReleaseHistory
  let key: KeyObject | undefined
  if (fixtures) {
    const history = createFixtureReleaseHistory()
    core = history.core.map(coreReleaseFrom)
    desktop = history.desktop.map(desktopReleaseFrom)
    tui = history.tui.map(tuiReleaseFrom)
    adapters = fixtureAdapterHistory(history)
    key = readSigningKey() ?? generateKeyPairSync('ed25519').privateKey
  } else {
    const options = { repo, apiUrl, token }
    const cliTag = await resolveTag(args['cli-tag'], '', 'v*', options)
    const desktopTag = await resolveTag(
      args['desktop-tag'],
      DESKTOP_TAG_PREFIX,
      'desktop-v*',
      options
    )
    const tuiTag = await resolveTag(args['tui-tag'], TUI_TAG_PREFIX, 'tui-v*', options)
    const adapterTag = await resolveTag(
      args['adapter-tag'],
      ADAPTER_TAG_PREFIX,
      'adapters-v*',
      options
    )
    core = [coreReleaseFrom(await fetchRelease({ ...options, tag: cliTag }))]
    desktop = [desktopReleaseFrom(await fetchRelease({ ...options, tag: desktopTag }))]
    tui = [tuiReleaseFrom(await fetchRelease({ ...options, tag: tuiTag }))]
    const legacy = await fetchRelease({ ...options, tag: adapterTag })
    adapters = adapterHistoryFromReleases(
      adapterReleasesFromLegacy(legacy, ['opencode', 'claude', 'pi'])
    )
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
    core,
    desktop,
    tui,
    adapters,
    themes: loadThemes(pathArg(args.themes, resolve(APP_ROOT, 'themes/clara'))),
    ...(key ? { signingKey: key } : {}),
    allowUnsigned: unsigned || fixtures,
    full: true,
    templatesDir: resolve(APP_ROOT, 'templates'),
  })
  console.log(
    `Registered ${result.packages.length} packages (core ${result.coreVersion ?? 'none'}) in ${outDir}`
  )
}

function fixtureAdapterHistory(history: FixtureReleaseHistory): AdapterReleaseHistory {
  const legacy = history.legacyAdapters.flatMap((release) =>
    adapterReleasesFromLegacy(release, ['opencode', 'claude', 'pi'])
  )
  return adapterHistoryFromReleases([
    ...legacy,
    ...fixtureKindReleases(history, 'opencode'),
    ...fixtureKindReleases(history, 'claude'),
    ...fixtureKindReleases(history, 'pi'),
  ])
}

function fixtureKindReleases(history: FixtureReleaseHistory, kind: AdapterKind): AdapterRelease[] {
  return (history.adapters[kind] ?? []).map((release) => adapterReleaseFromKind(release, kind))
}

function adapterHistoryFromReleases(releases: readonly AdapterRelease[]): AdapterReleaseHistory {
  return {
    opencode: releases.filter((release) => release.adapters.opencode),
    claude: releases.filter((release) => release.adapters.claude),
    pi: releases.filter((release) => release.adapters.pi),
  }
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
  serveRegistry({ dir: pathArg(args.dir, resolve(APP_ROOT, 'dist')), host, port })
}

async function resolveTag(
  value: unknown,
  prefix: string,
  label: string,
  options: { repo: string; apiUrl: string; token?: string }
): Promise<string> {
  const requested = stringArg(value)
  if (!requested || requested === 'latest') {
    return fetchLatestReleaseTag({ ...options, prefix, label })
  }
  return requested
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

  registry build [--fixtures] [--out dist] [--cli-tag latest] [--desktop-tag latest]
                 [--tui-tag latest] [--adapter-tag latest] [--repo owner/repo]
                 [--base-url url] [--unsigned]
  registry check [--dir dist] [--local] [--base-url url]
  registry dev   [--adapters dist/adapters] [--themes themes/clara] [--out dist/dev]
                 [--host 127.0.0.1] [--port 8799] [--build-only]
  registry serve [--dir dist] [--host 127.0.0.1] [--port 8799]

Set CLARA_RELEASE_SIGNING_KEY for a signed deployment. --fixtures builds a
deterministic signed registry with no network access.
`)
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

main().catch((cause) => {
  console.error(`registry: ${message(cause)}`)
  process.exit(1)
})
