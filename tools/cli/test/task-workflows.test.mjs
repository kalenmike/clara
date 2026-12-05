import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8' })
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
  assert.match(result.stdout, /pnpm build:registry/)
})

test('release cli help documents the tag options', () => {
  const result = run(['release', 'cli', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /--version <v>/)
  assert.match(result.stdout, /--dry-run/)
  assert.match(result.stdout, /--wait/)
  assert.match(result.stdout, /pnpm task release cli --version 0\.2\.0/)
  assert.match(result.stdout, /package-releases\.yml/)
})

test('release desktop help documents the desktop tag', () => {
  const result = run(['release', 'desktop', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /desktop-v<version>/)
  assert.match(result.stdout, /desktop-releases\.yml/)
  assert.match(result.stdout, /pnpm task desktop package/)
})

test('release tui help documents the terminal tag', () => {
  const result = run(['release', 'tui', '--help'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /tui-v<version>/)
  assert.match(result.stdout, /tui-releases\.yml/)
  assert.match(result.stdout, /pnpm task release tui --version 0\.2\.0/)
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

test('release cli dry-run prints the tag commands without tagging', () => {
  const result = run(['release', 'cli', '--version', '0.0.0-task-test', '--dry-run'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Tag:\s+v0\.0\.0-task-test/)
  assert.match(result.stdout, /git tag -a v0\.0\.0-task-test/)
  assert.match(result.stdout, /git push origin v0\.0\.0-task-test/)
  assert.match(result.stdout, /Remember:/)
  assert.match(result.stdout, /pnpm build:registry/)

  const tags = spawnSync('git', ['tag', '--list', 'v0.0.0-task-test'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(tags.stdout.trim(), '')
})

test('release desktop dry-run uses the desktop tag prefix', () => {
  const result = run(['release', 'desktop', '--version', '0.0.0-task-test', '--dry-run', '--wait'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Tag:\s+desktop-v0\.0\.0-task-test/)
  assert.match(result.stdout, /git tag -a desktop-v0\.0\.0-task-test/)
  assert.match(result.stdout, /gh run watch <run-id> --exit-status/)
})

test('release tui dry-run uses the terminal tag prefix', () => {
  const result = run(['release', 'tui', '--version', '0.0.0-task-test', '--dry-run', '--wait'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Tag:\s+tui-v0\.0\.0-task-test/)
  assert.match(result.stdout, /git tag -a tui-v0\.0\.0-task-test/)
  assert.match(result.stdout, /gh run watch <run-id> --exit-status/)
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
