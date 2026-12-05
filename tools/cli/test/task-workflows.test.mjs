import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { bumpVersion, compareVersions } from '../src/lib/release-version.mjs'
import { readChannelVersion, releaseTarget } from '../src/lib/release-sources.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
}

function tagFor(id, version) {
  return `${releaseTarget(id).tagPrefix}${version}`
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

test('deploy help lists the three targets and registry reminders', () => {
  const result = run(['deploy', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /web\s+Build and deploy the web client/)
  assert.match(result.stdout, /relay\s+Build and deploy the relay Worker/)
  assert.match(result.stdout, /registry\s+Rebuild, verify, and deploy the signed registry tree/)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /Every target builds first/)
  assert.match(result.stdout, /--dry-run/)
  assert.match(result.stdout, /CLARA_RELEASE_SIGNING_KEY/)
  assert.match(result.stdout, /pnpm task deploy registry/)
})

function deployDryRun(target, ...args) {
  const result = run(['deploy', target, '--dry-run', ...args])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Would run:/)
  return result.stdout
}

test('web deploy dry-run builds the workspace before deploying', () => {
  const stdout = deployDryRun('web')
  const build = stdout.indexOf('pnpm build')
  const deploy = stdout.indexOf('pnpm --filter @clara/web run deploy')
  assert.ok(build >= 0, stdout)
  assert.ok(deploy > build, stdout)
})

test('relay deploy dry-run builds the Worker before deploying', () => {
  const stdout = deployDryRun('relay')
  const build = stdout.indexOf('pnpm --filter @clara/relay run build')
  const deploy = stdout.indexOf('pnpm --filter @clara/relay run deploy')
  assert.ok(build >= 0, stdout)
  assert.ok(deploy > build, stdout)
})

test('registry deploy dry-run rebuilds and verifies before deploying', () => {
  const stdout = deployDryRun('registry')
  const build = stdout.indexOf('pnpm build:registry')
  const check = stdout.indexOf('pnpm check:registry')
  const deploy = stdout.indexOf('pnpm --filter @clara/registry-site run deploy')
  assert.ok(build >= 0, stdout)
  assert.ok(check > build, stdout)
  assert.ok(deploy > check, stdout)
})

test('deploy dry-run forwards unknown options to the deploy step only', () => {
  const stdout = deployDryRun('web', '--branch', 'preview')
  assert.match(stdout, /pnpm --filter @clara\/web run deploy --branch preview/)
  assert.doesNotMatch(stdout, /pnpm build --branch/)
})

test('release help lists adapters, desktop, tui, and cli channels', () => {
  const result = run(['release', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /adapters\s+Dispatch the adapter release workflow/)
  assert.match(result.stdout, /desktop\s+Tag and push a desktop release/)
  assert.match(result.stdout, /tui\s+Tag and push a terminal-client release/)
  assert.match(result.stdout, /cli\s+Tag and push a packaged-command release/)
  assert.match(result.stdout, /pnpm task release cli patch/)
  assert.match(result.stdout, /pnpm build:registry/)
  assert.match(result.stdout, /--registry/)
})

test('release cli help documents the bump and release options', () => {
  const result = run(['release', 'cli', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /major\|minor\|patch/)
  assert.match(result.stdout, /--version <semver>/)
  assert.match(result.stdout, /--dry-run/)
  assert.match(result.stdout, /--no-wait/)
  assert.match(result.stdout, /--registry/)
  assert.match(result.stdout, /pnpm task release cli patch/)
  assert.match(result.stdout, /package-releases\.yml/)
})

test('release desktop help documents the bump and desktop tag', () => {
  const result = run(['release', 'desktop', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /major\|minor\|patch/)
  assert.match(result.stdout, /desktop-v<version>/)
  assert.match(result.stdout, /desktop-releases\.yml/)
  assert.match(result.stdout, /pnpm task desktop package/)
  assert.match(result.stdout, /--no-wait/)
  assert.match(result.stdout, /--registry/)
})

test('release tui help documents the bump and terminal tag', () => {
  const result = run(['release', 'tui', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /major\|minor\|patch/)
  assert.match(result.stdout, /tui-v<version>/)
  assert.match(result.stdout, /tui-releases\.yml/)
  assert.match(result.stdout, /pnpm task release tui major/)
  assert.match(result.stdout, /--no-wait/)
  assert.match(result.stdout, /--registry/)
})

test('desktop help lists every desktop workflow', () => {
  const result = run(['desktop', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /docker\s+Build Linux desktop bundles in Docker/)
  assert.match(result.stdout, /package\s+Build this platform/)
  assert.match(result.stdout, /reinstall\s+Build and install the desktop app/)
  assert.match(result.stdout, /install\s+Install an existing desktop build/)
  assert.match(result.stdout, /uninstall\s+Remove the installed desktop app/)
  assert.match(result.stdout, /icons\s+Regenerate the desktop icon set/)
})

test('cli help lists reinstall, install, uninstall, and smoke', () => {
  const result = run(['cli', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /reinstall\s+Build, stop, install, and start/)
  assert.match(result.stdout, /install\s+Install an existing packaged-command build/)
  assert.match(result.stdout, /uninstall\s+Remove the installed packaged command/)
  assert.match(result.stdout, /smoke\s+Build and smoke the packaged binary/)
})

test('tui help lists build, install, uninstall, smoke, and reinstall', () => {
  const result = run(['tui', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /build\s+Build the Bun clara-tui binary/)
  assert.match(result.stdout, /install\s+Install an existing terminal build/)
  assert.match(result.stdout, /uninstall\s+Remove the installed terminal client/)
  assert.match(result.stdout, /smoke\s+Build and smoke the terminal binary/)
  assert.match(result.stdout, /reinstall\s+Build and install the terminal client/)
})

test('tui reinstall dry-run prints the build and install plan', () => {
  const result = run(['tui', 'reinstall', '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Would run:/)
  assert.match(result.stdout, /pnpm tui:binary/)
  assert.match(result.stdout, /pnpm task tui install --dry-run/)
})

test('hub help lists headless', () => {
  const result = run(['hub', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /headless\s+Build a headless hub archive/)
})

test('icons help lists the render and desktop follow-up', () => {
  const result = run(['icons', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Regenerate the PWA, desktop, and docs icons/)
  assert.match(result.stdout, /pnpm task icons/)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /pnpm task desktop icons/)
})

test('release cli patch dry-run plans the bump without touching the branch', () => {
  const current = readChannelVersion(root, 'cli')
  const next = bumpVersion(current, 'patch')
  const tag = tagFor('cli', next)
  const result = run(['release', 'cli', 'patch', '--dry-run'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, new RegExp(`Current:\\s+${escapeRegex(current)}`))
  assert.match(result.stdout, new RegExp(`Version:\\s+${escapeRegex(next)}`))
  assert.match(result.stdout, new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  assert.match(
    result.stdout,
    new RegExp(`apps/cli/package\\.json: ${escapeRegex(current)} -> ${escapeRegex(next)}`)
  )
  assert.match(result.stdout, new RegExp(`chore\\(release\\): cli ${escapeRegex(next)}`))
  assert.match(
    result.stdout,
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara ${escapeRegex(next)}"`)
  )
  assert.match(result.stdout, /git push origin main/)
  assert.match(result.stdout, new RegExp(`git push origin ${escapeRegex(tag)}`))
  assert.match(result.stdout, /package-releases\.yml/)
  assert.match(result.stdout, /gh run watch <run-id> --exit-status/)
  assert.match(result.stdout, /Dry run: skipped origin\/main fetch/)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /pnpm build:registry/)
})

test('release desktop minor dry-run updates every desktop version file', () => {
  const current = readChannelVersion(root, 'desktop')
  const next = bumpVersion(current, 'minor')
  const tag = tagFor('desktop', next)
  const result = run(['release', 'desktop', 'minor', '--dry-run', '--no-wait'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, new RegExp(`Version:\\s+${escapeRegex(next)}`))
  assert.match(result.stdout, new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  assert.match(result.stdout, /apps\/desktop\/package\.json:/)
  assert.match(result.stdout, /apps\/desktop\/src-tauri\/tauri\.conf\.json:/)
  assert.match(result.stdout, /apps\/desktop\/src-tauri\/Cargo\.toml:/)
  assert.match(result.stdout, /apps\/desktop\/src-tauri\/Cargo\.lock:/)
  assert.match(result.stdout, /chore\(release\): desktop /)
  assert.match(
    result.stdout,
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara Desktop ${escapeRegex(next)}"`)
  )
  assert.match(result.stdout, /desktop-releases\.yml/)
  assert.match(result.stdout, /--no-wait: stop after pushing the tag/)
  assert.doesNotMatch(result.stdout, /gh run watch <run-id>/)
})

test('release tui major dry-run plans the registry follow-up', () => {
  const current = readChannelVersion(root, 'tui')
  const next = bumpVersion(current, 'major')
  const tag = tagFor('tui', next)
  const result = run(['release', 'tui', 'major', '--dry-run', '--registry'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, new RegExp(`Version:\\s+${escapeRegex(next)}`))
  assert.match(result.stdout, new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  assert.match(result.stdout, /apps\/tui\/package\.json:/)
  assert.match(
    result.stdout,
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara Terminal ${escapeRegex(next)}"`)
  )
  assert.match(result.stdout, /tui-releases\.yml/)
  assert.match(result.stdout, /gh run watch <run-id> --exit-status/)
  assert.match(result.stdout, /gh workflow run registry-releases\.yml/)
})

test('release cli dry-run accepts an exact --version', () => {
  const current = readChannelVersion(root, 'cli')
  const exact = compareVersions('1.0.0', current) > 0 ? '1.0.0' : bumpVersion(current, 'major')
  const tag = tagFor('cli', exact)
  const result = run(['release', 'cli', '--version', exact, '--dry-run'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, new RegExp(`Current:\\s+${escapeRegex(current)}`))
  assert.match(result.stdout, new RegExp(`Version:\\s+${escapeRegex(exact)}`))
  assert.match(result.stdout, new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  assert.match(result.stdout, new RegExp(`chore\\(release\\): cli ${escapeRegex(exact)}`))
})

test('release rejects both a bump level and --version', () => {
  const result = run(['release', 'cli', 'patch', '--version', '1.0.0', '--dry-run'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /pass either a bump level or --version, not both/)
})

test('release rejects a missing version selection', () => {
  const result = run(['release', 'cli', '--dry-run'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /pass major, minor, or patch, or --version <semver>/)
})

test('release rejects an invalid bump level', () => {
  const result = run(['release', 'cli', 'huge', '--dry-run'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /invalid bump level "huge"/)
})

test('release rejects a non-increasing exact version', () => {
  const current = readChannelVersion(root, 'cli')
  const result = run(['release', 'cli', '--version', current, '--dry-run'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /must be greater than current/)
})

test('release rejects a non-semver version', () => {
  const result = run(['release', 'cli', '--version', 'not-a-version', '--dry-run'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /Invalid version/)
})

test('cli reinstall dry-run prints the full plan without stopping the stack', () => {
  const result = run(['cli', 'reinstall', '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Would run:/)
  assert.match(result.stdout, /pnpm cli:build/)
  assert.match(result.stdout, /clara stop/)
  assert.match(result.stdout, /pnpm task cli install/)
  assert.match(result.stdout, /clara start/)
})

test('cli reinstall dry-run respects --no-stop, --no-start, and --from', () => {
  const result = run([
    'cli',
    'reinstall',
    '--dry-run',
    '--no-stop',
    '--no-start',
    '--from',
    'apps/cli/dist/package/bun-linux-x64',
  ])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Using existing build: apps\/cli\/dist\/package\/bun-linux-x64/)
  assert.doesNotMatch(result.stdout, /clara stop/)
  assert.doesNotMatch(result.stdout, /clara start/)
  assert.match(
    result.stdout,
    /pnpm task cli install --from apps\/cli\/dist\/package\/bun-linux-x64/
  )
})

test(
  'desktop reinstall dry-run never builds Docker',
  { skip: process.platform !== 'linux' },
  () => {
    const result = run(['desktop', 'reinstall', '--dry-run'])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /pnpm task desktop docker/)
    assert.match(result.stdout, /pnpm task desktop install --from dist\/desktop/)
  }
)

test(
  'desktop reinstall --host dry-run uses the host build',
  { skip: process.platform !== 'linux' },
  () => {
    const result = run(['desktop', 'reinstall', '--host', '--dry-run'])
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /pnpm desktop:build/)
    assert.match(result.stdout, /apps\/desktop\/src-tauri\/target\/release/)
  }
)
