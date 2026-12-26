import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { artifactInputPaths, isShippedPath } from '../src/lib/release-paths.mjs'
import { statusIsPending } from '../src/task/release-status.mjs'
import {
  checkRegistry,
  evaluateArtifact,
  fetchPublishedReleases,
  normalizeRegistryUrl,
  normalizeRepo,
  parseCommitLog,
  parseGitHubRepo,
  parsePublishedReleases,
  releaseTagInfo,
  renderReleaseStatus,
  selectLatestRelease,
  summarize,
} from '../src/lib/release-status.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', cwd: root })
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function artifact(id, localVersion, latestVersion) {
  return {
    id,
    localVersion,
    latest: latestVersion ? { tag: `${id}-v${latestVersion}`, version: latestVersion } : null,
  }
}

it('parses GitHub remotes and explicit repositories', () => {
  expect(parseGitHubRepo('git@github.com:kalenmike/clara.git')).toBe('kalenmike/clara')
  expect(parseGitHubRepo('https://github.com/kalenmike/clara.git')).toBe('kalenmike/clara')
  expect(parseGitHubRepo('ssh://git@github.com/kalenmike/clara')).toBe('kalenmike/clara')
  expect(parseGitHubRepo('https://gitlab.com/kalenmike/clara')).toBe(undefined)
  expect(normalizeRepo('kalenmike/clara.git')).toBe('kalenmike/clara')
  expect(() => normalizeRepo('clara')).toThrow(/owner\/repo/)
})

it('normalizes the registry default to v1', () => {
  expect(normalizeRegistryUrl('http://127.0.0.1:8799')).toBe('http://127.0.0.1:8799/v1')
  expect(normalizeRegistryUrl('https://registry.example/v1/')).toBe('https://registry.example/v1')
})

it('maps channel tags and the legacy adapter tag to versions', () => {
  expect(releaseTagInfo('cli', 'v0.2.0')).toEqual({ version: '0.2.0', legacy: false })
  expect(releaseTagInfo('desktop', 'desktop-v1.2.3')).toEqual({
    version: '1.2.3',
    legacy: false,
  })
  expect(releaseTagInfo('tui', 'tui-v1.2.3')).toEqual({
    version: '1.2.3',
    legacy: false,
  })
  expect(releaseTagInfo('opencode', 'adapter-opencode-v0.2.0')).toEqual({
    version: '0.2.0',
    legacy: false,
  })
  expect(releaseTagInfo('claude', 'adapters-v0.1.0')).toEqual({
    version: '0.1.0',
    legacy: true,
  })
  expect(releaseTagInfo('claude', 'adapter-opencode-v0.2.0')).toBe(undefined)
  expect(releaseTagInfo('cli', 'vnot-semver')).toBe(undefined)
})

it('selects the newest release by semver and publish time', () => {
  const releases = [
    { tag: 'adapter-opencode-v0.2.0', publishedAt: '2026-01-01T00:00:00Z' },
    { tag: 'adapter-opencode-v0.1.0', publishedAt: '2026-02-01T00:00:00Z' },
    { tag: 'adapter-opencode-v0.2.0-dev.1', publishedAt: '2026-03-01T00:00:00Z' },
    { tag: 'adapters-v0.3.0', publishedAt: '2026-04-01T00:00:00Z' },
  ]
  const latest = selectLatestRelease('opencode', releases)
  expect(latest.tag).toBe('adapters-v0.3.0')
  expect(latest.version).toBe('0.3.0')
  expect(latest.legacy).toBe(true)

  const stable = selectLatestRelease(
    'opencode',
    releases.filter((entry) => !entry.tag.startsWith('adapters-'))
  )
  expect(stable.tag).toBe('adapter-opencode-v0.2.0')
})

it('prefers a per-kind adapter tag over a legacy tag at the same version', () => {
  const latest = selectLatestRelease('claude', [
    { tag: 'adapters-v0.1.0', publishedAt: '2026-02-01T00:00:00Z' },
    { tag: 'adapter-claude-v0.1.0', publishedAt: '2026-01-01T00:00:00Z' },
  ])
  expect(latest.tag).toBe('adapter-claude-v0.1.0')
  expect(latest.legacy).toBe(false)
})

it('ignores drafts and malformed release entries', () => {
  const releases = parsePublishedReleases([
    { tag_name: 'v0.1.0', published_at: '2026-01-01T00:00:00Z' },
    { tag_name: 'v0.2.0', draft: true },
    { tag_name: '', draft: false },
    { tag_name: 'v0.3.0', prerelease: true },
    null,
  ])
  expect(releases).toEqual([
    { tag: 'v0.1.0', publishedAt: '2026-01-01T00:00:00Z' },
    { tag: 'v0.3.0', prerelease: true },
  ])
})

it('fetches every release page with the configured token', async () => {
  const urls = []
  let authorization
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    tag_name: `v0.0.${index}`,
  }))
  const fetchImpl = async (url, init) => {
    urls.push(url)
    authorization = init.headers.authorization
    return urls.length === 1 ? jsonResponse(firstPage) : jsonResponse([{ tag_name: 'v9.9.9' }])
  }

  const releases = await fetchPublishedReleases({
    repo: 'kalenmike/clara',
    token: 'secret',
    fetchImpl,
  })

  expect(urls.length).toBe(2)
  expect(urls[0]).toMatch(/per_page=100&page=1/)
  expect(urls[1]).toMatch(/per_page=100&page=2/)
  expect(authorization).toBe('Bearer secret')
  expect(releases.length).toBe(101)
  expect(releases.at(-1).tag).toBe('v9.9.9')
})

it('filters docs and tests while parsing shipped commits', () => {
  const log = [
    '\x1eabc1234\x1fabc1234\x1ffeat(cli): keep the change',
    'apps/cli/src/main.ts',
    'apps/cli/src/main.test.ts',
    '',
    '\x1edef5678\x1fdef5678\x1ftest(cli): only tests',
    'apps/cli/test/main.test.ts',
    'docs/notes.md',
    '',
    '\x1e0123456\x1f0123456\x1ffix(cli): another change',
    'packages/contracts/shared-types/src/frame.ts',
  ].join('\n')

  const commits = parseCommitLog(log)
  expect(commits.length).toBe(2)
  expect(commits[0].files).toEqual(['apps/cli/src/main.ts'])
  expect(commits[1].files).toEqual(['packages/contracts/shared-types/src/frame.ts'])
})

it('marks only shipped paths as release inputs', () => {
  expect(isShippedPath('apps/cli/src/main.ts')).toBe(true)
  expect(isShippedPath('apps/cli/src/main.test.ts')).toBe(false)
  expect(isShippedPath('apps/cli/test/main.ts')).toBe(false)
  expect(isShippedPath('docs/development.md')).toBe(false)
  expect(isShippedPath('packages/adapters/runtime/src/update.ts')).toBe(true)
})

it('scopes CLI inputs to the embedded web, panel, engine, and relay sources', () => {
  const paths = artifactInputPaths(root, 'cli')
  for (const expected of [
    'apps/cli',
    'apps/web',
    'apps/hub/panel',
    'apps/hub/server',
    'apps/engine',
    'packages/orchestration/engine',
    'infra/relay/src',
    'tools/build',
  ]) {
    expect(paths.includes(expected), expected).toBeTruthy()
  }
  expect(!paths.includes('apps/adapters/opencode')).toBeTruthy()
  expect(!paths.includes('apps/desktop')).toBeTruthy()
})

it('scopes desktop inputs to the desktop shell and web client', () => {
  const paths = artifactInputPaths(root, 'desktop')
  expect(paths.includes('apps/desktop')).toBeTruthy()
  expect(paths.includes('apps/web')).toBeTruthy()
  expect(!paths.includes('apps/hub/server')).toBeTruthy()
  expect(!paths.includes('apps/tui')).toBeTruthy()
})

it('scopes terminal inputs to the SDK graph', () => {
  const paths = artifactInputPaths(root, 'tui')
  expect(paths.includes('apps/tui')).toBeTruthy()
  expect(paths.includes('packages/client/sdk')).toBeTruthy()
  expect(!paths.includes('apps/web')).toBeTruthy()
  expect(!paths.includes('apps/adapters/opencode')).toBeTruthy()
})

it('scopes adapter inputs to their own workspace dependencies', () => {
  const opencode = artifactInputPaths(root, 'opencode')
  expect(opencode.includes('apps/adapters/opencode')).toBeTruthy()
  expect(opencode.includes('packages/adapters/binding')).toBeTruthy()
  expect(opencode.includes('packages/adapters/runtime')).toBeTruthy()
  expect(opencode.includes('tools/adapters/build.mjs')).toBeTruthy()

  const claude = artifactInputPaths(root, 'claude')
  expect(claude.includes('apps/adapters/claude')).toBeTruthy()
  expect(claude.includes('packages/adapters/runtime')).toBeTruthy()
  expect(!claude.includes('packages/adapters/binding')).toBeTruthy()

  const pi = artifactInputPaths(root, 'pi')
  expect(pi.includes('apps/adapters/pi')).toBeTruthy()
  expect(!pi.includes('packages/adapters/binding')).toBeTruthy()
})

it('classifies every artifact state', () => {
  const changes = { commits: 2, files: ['apps/cli/src/main.ts'] }
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: null,
      tagCommit: undefined,
      changes,
    }).state
  ).toBe('not-released')
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: undefined,
      changes,
    }).state
  ).toBe('unknown')
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state
  ).toBe('checkout-behind')
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.3.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state
  ).toBe('release-required')
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.2.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes,
    }).state
  ).toBe('release-required')
  expect(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.2.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state
  ).toBe('up-to-date')
})

it('summarizes artifact states', () => {
  expect(
    summarize([
      { state: 'up-to-date' },
      { state: 'release-required' },
      { state: 'not-released' },
      { state: 'checkout-behind' },
      { state: 'unknown' },
    ])
  ).toEqual({
    upToDate: 1,
    releaseRequired: 1,
    notReleased: 1,
    checkoutBehind: 1,
    unknown: 1,
  })
})

it('check mode fails only for pending releases or a pending registry deploy', () => {
  expect(
    statusIsPending({
      artifacts: [{ state: 'up-to-date' }],
      registry: { state: 'up-to-date' },
    })
  ).toBe(false)
  expect(
    statusIsPending({
      artifacts: [{ state: 'release-required' }],
      registry: { state: 'up-to-date' },
    })
  ).toBe(true)
  expect(
    statusIsPending({
      artifacts: [{ state: 'not-released' }],
      registry: { state: 'unknown' },
    })
  ).toBe(true)
  expect(
    statusIsPending({
      artifacts: [{ state: 'checkout-behind' }],
      registry: { state: 'deploy-required' },
    })
  ).toBe(true)
})

it('reports registry deploy status from package manifests', async () => {
  const artifacts = [
    artifact('cli', '0.2.0', '0.2.0'),
    artifact('desktop', '0.2.0', '0.2.0'),
    artifact('tui', '0.2.0', '0.2.0'),
    artifact('opencode', '0.2.0', '0.2.0'),
    artifact('claude', '0.2.0', '0.2.0'),
    artifact('pi', '0.2.0', '0.2.0'),
    artifact('antigravity', '0.2.0', '0.2.0'),
  ]
  const fetchImpl = async (url) => {
    if (url.endsWith('/core/clara/index.json')) {
      return jsonResponse({ versions: { '0.2.0': {} } })
    }
    if (url.endsWith('/providers/clara/interfaces/desktop/index.json')) {
      return jsonResponse({ versions: { '0.1.0': {} } })
    }
    if (url.includes('/interfaces/tui/')) return new Response('not found', { status: 404 })
    if (url.includes('/adapters/')) return jsonResponse({ versions: { '0.2.0': {} } })
    return new Response('not found', { status: 404 })
  }

  const result = await checkRegistry({
    artifacts,
    registryUrl: 'https://registry.test/v1',
    fetchImpl,
  })

  expect(result.state).toBe('deploy-required')
  expect(result.missing).toEqual(['desktop', 'tui'])
})

it('renders pending releases and the registry deploy command', () => {
  const output = renderReleaseStatus({
    repository: 'kalenmike/clara',
    ref: 'origin/main',
    head: 'abc1234',
    releasesSource: 'github',
    warnings: [],
    artifacts: [
      {
        id: 'cli',
        label: 'Clara',
        tagPrefix: 'v',
        localVersion: '0.1.0',
        latest: { tag: 'v0.1.0', version: '0.1.0', legacy: false },
        changes: { commits: 2, files: ['apps/cli/src/main.ts'], recent: [] },
        state: 'release-required',
        reason: '2 commits and 1 shipped file since v0.1.0.',
        command: 'pnpm task release cli patch',
      },
    ],
    registry: {
      url: 'https://registry.test/v1',
      state: 'deploy-required',
      missing: ['cli'],
      errors: [],
    },
    summary: {
      upToDate: 0,
      releaseRequired: 1,
      notReleased: 0,
      checkoutBehind: 0,
      unknown: 0,
    },
  })

  expect(output).toMatch(/Clara release status/)
  expect(output).toMatch(/cli\s+v0\.1\.0\s+0\.1\.0\s+2\s+release required/)
  expect(output).toMatch(/next: pnpm task release cli patch/)
  expect(output).toMatch(/Registry: deploy required \(cli missing\)/)
  expect(output).toMatch(/next: pnpm task deploy registry/)
})

it('offline status reports every artifact from local tags', () => {
  const result = run(['release', 'status', '--offline', '--json'])
  expect(result.status, result.stderr).toBe(0)

  const report = JSON.parse(result.stdout)
  expect(report.schemaVersion).toBe(1)
  expect(report.repository).toBe('kalenmike/clara')
  expect(report.releasesSource).toBe('local-tags')
  expect(report.artifacts.map((entry) => entry.id)).toEqual([
    'cli',
    'desktop',
    'tui',
    'opencode',
    'claude',
    'pi',
    'antigravity',
    'codex',
  ])
  expect(report.registry.state).toBe('skipped')
  expect(
    report.summary.upToDate +
      report.summary.releaseRequired +
      report.summary.notReleased +
      report.summary.checkoutBehind +
      report.summary.unknown
  ).toBe(8)
})
