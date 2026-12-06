import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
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

test('parses GitHub remotes and explicit repositories', () => {
  assert.equal(parseGitHubRepo('git@github.com:kalenmike/clara.git'), 'kalenmike/clara')
  assert.equal(parseGitHubRepo('https://github.com/kalenmike/clara.git'), 'kalenmike/clara')
  assert.equal(parseGitHubRepo('ssh://git@github.com/kalenmike/clara'), 'kalenmike/clara')
  assert.equal(parseGitHubRepo('https://gitlab.com/kalenmike/clara'), undefined)
  assert.equal(normalizeRepo('kalenmike/clara.git'), 'kalenmike/clara')
  assert.throws(() => normalizeRepo('clara'), /owner\/repo/)
})

test('normalizes the registry default to v1', () => {
  assert.equal(normalizeRegistryUrl('http://127.0.0.1:8799'), 'http://127.0.0.1:8799/v1')
  assert.equal(normalizeRegistryUrl('https://registry.example/v1/'), 'https://registry.example/v1')
})

test('maps channel tags and the legacy adapter tag to versions', () => {
  assert.deepEqual(releaseTagInfo('cli', 'v0.2.0'), { version: '0.2.0', legacy: false })
  assert.deepEqual(releaseTagInfo('desktop', 'desktop-v1.2.3'), {
    version: '1.2.3',
    legacy: false,
  })
  assert.deepEqual(releaseTagInfo('tui', 'tui-v1.2.3'), {
    version: '1.2.3',
    legacy: false,
  })
  assert.deepEqual(releaseTagInfo('opencode', 'adapter-opencode-v0.2.0'), {
    version: '0.2.0',
    legacy: false,
  })
  assert.deepEqual(releaseTagInfo('claude', 'adapters-v0.1.0'), {
    version: '0.1.0',
    legacy: true,
  })
  assert.equal(releaseTagInfo('claude', 'adapter-opencode-v0.2.0'), undefined)
  assert.equal(releaseTagInfo('cli', 'vnot-semver'), undefined)
})

test('selects the newest release by semver and publish time', () => {
  const releases = [
    { tag: 'adapter-opencode-v0.2.0', publishedAt: '2026-01-01T00:00:00Z' },
    { tag: 'adapter-opencode-v0.1.0', publishedAt: '2026-02-01T00:00:00Z' },
    { tag: 'adapter-opencode-v0.2.0-dev.1', publishedAt: '2026-03-01T00:00:00Z' },
    { tag: 'adapters-v0.3.0', publishedAt: '2026-04-01T00:00:00Z' },
  ]
  const latest = selectLatestRelease('opencode', releases)
  assert.equal(latest.tag, 'adapters-v0.3.0')
  assert.equal(latest.version, '0.3.0')
  assert.equal(latest.legacy, true)

  const stable = selectLatestRelease(
    'opencode',
    releases.filter((entry) => !entry.tag.startsWith('adapters-'))
  )
  assert.equal(stable.tag, 'adapter-opencode-v0.2.0')
})

test('prefers a per-kind adapter tag over a legacy tag at the same version', () => {
  const latest = selectLatestRelease('claude', [
    { tag: 'adapters-v0.1.0', publishedAt: '2026-02-01T00:00:00Z' },
    { tag: 'adapter-claude-v0.1.0', publishedAt: '2026-01-01T00:00:00Z' },
  ])
  assert.equal(latest.tag, 'adapter-claude-v0.1.0')
  assert.equal(latest.legacy, false)
})

test('ignores drafts and malformed release entries', () => {
  const releases = parsePublishedReleases([
    { tag_name: 'v0.1.0', published_at: '2026-01-01T00:00:00Z' },
    { tag_name: 'v0.2.0', draft: true },
    { tag_name: '', draft: false },
    { tag_name: 'v0.3.0', prerelease: true },
    null,
  ])
  assert.deepEqual(releases, [
    { tag: 'v0.1.0', publishedAt: '2026-01-01T00:00:00Z' },
    { tag: 'v0.3.0', prerelease: true },
  ])
})

test('fetches every release page with the configured token', async () => {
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

  assert.equal(urls.length, 2)
  assert.match(urls[0], /per_page=100&page=1/)
  assert.match(urls[1], /per_page=100&page=2/)
  assert.equal(authorization, 'Bearer secret')
  assert.equal(releases.length, 101)
  assert.equal(releases.at(-1).tag, 'v9.9.9')
})

test('filters docs and tests while parsing shipped commits', () => {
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
  assert.equal(commits.length, 2)
  assert.deepEqual(commits[0].files, ['apps/cli/src/main.ts'])
  assert.deepEqual(commits[1].files, ['packages/contracts/shared-types/src/frame.ts'])
})

test('marks only shipped paths as release inputs', () => {
  assert.equal(isShippedPath('apps/cli/src/main.ts'), true)
  assert.equal(isShippedPath('apps/cli/src/main.test.ts'), false)
  assert.equal(isShippedPath('apps/cli/test/main.ts'), false)
  assert.equal(isShippedPath('docs/development.md'), false)
  assert.equal(isShippedPath('packages/adapters/runtime/src/update.ts'), true)
})

test('scopes CLI inputs to the embedded web, panel, engine, and relay sources', () => {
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
    assert.ok(paths.includes(expected), expected)
  }
  assert.ok(!paths.includes('apps/adapters/opencode'))
  assert.ok(!paths.includes('apps/desktop'))
})

test('scopes desktop inputs to the web client and host sidecar', () => {
  const paths = artifactInputPaths(root, 'desktop')
  assert.ok(paths.includes('apps/desktop'))
  assert.ok(paths.includes('apps/desktop/host'))
  assert.ok(paths.includes('apps/web'))
  assert.ok(!paths.includes('apps/hub/server'))
  assert.ok(!paths.includes('apps/tui'))
})

test('scopes terminal inputs to the SDK graph', () => {
  const paths = artifactInputPaths(root, 'tui')
  assert.ok(paths.includes('apps/tui'))
  assert.ok(paths.includes('packages/client/sdk'))
  assert.ok(!paths.includes('apps/web'))
  assert.ok(!paths.includes('apps/adapters/opencode'))
})

test('scopes adapter inputs to their own workspace dependencies', () => {
  const opencode = artifactInputPaths(root, 'opencode')
  assert.ok(opencode.includes('apps/adapters/opencode'))
  assert.ok(opencode.includes('packages/adapters/binding'))
  assert.ok(opencode.includes('packages/adapters/runtime'))
  assert.ok(opencode.includes('tools/adapters/build.mjs'))

  const claude = artifactInputPaths(root, 'claude')
  assert.ok(claude.includes('apps/adapters/claude'))
  assert.ok(claude.includes('packages/adapters/runtime'))
  assert.ok(!claude.includes('packages/adapters/binding'))

  const pi = artifactInputPaths(root, 'pi')
  assert.ok(pi.includes('apps/adapters/pi'))
  assert.ok(!pi.includes('packages/adapters/binding'))
})

test('classifies every artifact state', () => {
  const changes = { commits: 2, files: ['apps/cli/src/main.ts'] }
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: null,
      tagCommit: undefined,
      changes,
    }).state,
    'not-released'
  )
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: undefined,
      changes,
    }).state,
    'unknown'
  )
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.1.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state,
    'checkout-behind'
  )
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.3.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state,
    'release-required'
  )
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.2.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes,
    }).state,
    'release-required'
  )
  assert.equal(
    evaluateArtifact({
      id: 'cli',
      localVersion: '0.2.0',
      latest: { tag: 'v0.2.0', version: '0.2.0' },
      tagCommit: 'abc',
      changes: { commits: 0, files: [] },
    }).state,
    'up-to-date'
  )
})

test('summarizes artifact states', () => {
  assert.deepEqual(
    summarize([
      { state: 'up-to-date' },
      { state: 'release-required' },
      { state: 'not-released' },
      { state: 'checkout-behind' },
      { state: 'unknown' },
    ]),
    {
      upToDate: 1,
      releaseRequired: 1,
      notReleased: 1,
      checkoutBehind: 1,
      unknown: 1,
    }
  )
})

test('check mode fails only for pending releases or a pending registry deploy', () => {
  assert.equal(
    statusIsPending({
      artifacts: [{ state: 'up-to-date' }],
      registry: { state: 'up-to-date' },
    }),
    false
  )
  assert.equal(
    statusIsPending({
      artifacts: [{ state: 'release-required' }],
      registry: { state: 'up-to-date' },
    }),
    true
  )
  assert.equal(
    statusIsPending({
      artifacts: [{ state: 'not-released' }],
      registry: { state: 'unknown' },
    }),
    true
  )
  assert.equal(
    statusIsPending({
      artifacts: [{ state: 'checkout-behind' }],
      registry: { state: 'deploy-required' },
    }),
    true
  )
})

test('reports registry deploy status from package manifests', async () => {
  const artifacts = [
    artifact('cli', '0.2.0', '0.2.0'),
    artifact('desktop', '0.2.0', '0.2.0'),
    artifact('tui', '0.2.0', '0.2.0'),
    artifact('opencode', '0.2.0', '0.2.0'),
    artifact('claude', '0.2.0', '0.2.0'),
    artifact('pi', '0.2.0', '0.2.0'),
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

  assert.equal(result.state, 'deploy-required')
  assert.deepEqual(result.missing, ['desktop', 'tui'])
})

test('renders pending releases and the registry deploy command', () => {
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

  assert.match(output, /Clara release status/)
  assert.match(output, /cli\s+v0\.1\.0\s+0\.1\.0\s+2\s+release required/)
  assert.match(output, /next: pnpm task release cli patch/)
  assert.match(output, /Registry: deploy required \(cli missing\)/)
  assert.match(output, /next: pnpm task deploy registry/)
})

test('offline status reports every artifact from local tags', () => {
  const result = run(['release', 'status', '--offline', '--json'])
  assert.equal(result.status, 0, result.stderr)

  const report = JSON.parse(result.stdout)
  assert.equal(report.schemaVersion, 1)
  assert.equal(report.repository, 'kalenmike/clara')
  assert.equal(report.releasesSource, 'local-tags')
  assert.deepEqual(
    report.artifacts.map((entry) => entry.id),
    ['cli', 'desktop', 'tui', 'opencode', 'claude', 'pi']
  )
  assert.equal(report.registry.state, 'skipped')
  assert.equal(
    report.summary.upToDate +
      report.summary.releaseRequired +
      report.summary.notReleased +
      report.summary.checkoutBehind +
      report.summary.unknown,
    6
  )
})
