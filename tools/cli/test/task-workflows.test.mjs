import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { bumpVersion, compareVersions } from '../src/lib/release-version.mjs'
import { readChannelVersion, releaseTarget } from '../src/lib/release-sources.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const entry = join(root, 'tools', 'cli', 'src', 'task.mjs')

function run(args, options = {}) {
  return spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', ...options })
}

function nextVersion(id, level) {
  return bumpVersion(readChannelVersion(root, id), level)
}

function tagFor(id, version) {
  return `${releaseTarget(id).tagPrefix}${version}`
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

it('deploy help lists the three targets and registry reminders', () => {
  const result = run(['deploy', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/web\s+Build and deploy the web client/)
  expect(result.stdout).toMatch(/relay\s+Build and deploy the relay Worker/)
  expect(result.stdout).toMatch(/registry\s+Rebuild, verify, and deploy the signed registry tree/)
  expect(result.stdout).toMatch(/Remember:/)
  expect(result.stdout).toMatch(/Every target builds first/)
  expect(result.stdout).toMatch(/--dry-run/)
  expect(result.stdout).toMatch(/CLARA_RELEASE_SIGNING_KEY/)
  expect(result.stdout).toMatch(/pnpm task deploy registry/)
})

function deployDryRun(target, ...args) {
  const result = run(['deploy', target, '--dry-run', ...args])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Would run:/)
  return result.stdout
}

it('web deploy dry-run builds only the web dependency graph before deploying', () => {
  const stdout = deployDryRun('web')
  const build = stdout.indexOf('pnpm build --filter @clara/web')
  const deploy = stdout.indexOf('pnpm --filter @clara/web run deploy')
  expect(build >= 0, stdout).toBeTruthy()
  expect(deploy > build, stdout).toBeTruthy()
  expect(stdout).not.toMatch(/pnpm build\n/)
})

it('web deploy stamps the command channel version', () => {
  const stdout = deployDryRun('web')
  const version = readChannelVersion(root, 'cli')
  expect(stdout).toMatch(new RegExp(`Version: ${escapeRegex(version)}`))
})

it('relay deploy dry-run builds the Worker before deploying', () => {
  const stdout = deployDryRun('relay')
  const build = stdout.indexOf('pnpm --filter @clara/relay run build')
  const deploy = stdout.indexOf('pnpm --filter @clara/relay run deploy')
  expect(build >= 0, stdout).toBeTruthy()
  expect(deploy > build, stdout).toBeTruthy()
})

it('registry deploy dry-run rebuilds and verifies before deploying', () => {
  const stdout = deployDryRun('registry')
  const build = stdout.indexOf('pnpm build:registry')
  const check = stdout.indexOf('pnpm check:registry')
  const deploy = stdout.indexOf('pnpm --filter @clara/registry-site run deploy')
  expect(build >= 0, stdout).toBeTruthy()
  expect(check > build, stdout).toBeTruthy()
  expect(deploy > check, stdout).toBeTruthy()
})

it('deploy dry-run forwards unknown options to the deploy step only', () => {
  const stdout = deployDryRun('web', '--branch', 'preview')
  expect(stdout).toMatch(/pnpm --filter @clara\/web run deploy --branch preview/)
  expect(stdout).not.toMatch(/pnpm build --branch/)
})

it('release help lists status, test, adapters, all, registry, desktop, tui, and cli channels', () => {
  const result = run(['release', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/status\s+Compare published releases with main/)
  expect(result.stdout).toMatch(/test\s+Build host-platform test releases/)
  expect(result.stdout).toMatch(/adapters\s+Bump and dispatch adapter releases/)
  expect(result.stdout).toMatch(/all\s+Bump and release every channel/)
  expect(result.stdout).toMatch(/registry\s+Dispatch the registry workflow/)
  expect(result.stdout).toMatch(/desktop\s+Tag and push a desktop release/)
  expect(result.stdout).toMatch(/tui\s+Tag and push a terminal-client release/)
  expect(result.stdout).toMatch(/cli\s+Tag and push a packaged-command release/)
  expect(result.stdout).toMatch(/pnpm task release status/)
  expect(result.stdout).toMatch(/pnpm task release test/)
  expect(result.stdout).toMatch(/pnpm task registry --build/)
  expect(result.stdout).toMatch(/pnpm task release cli patch/)
  expect(result.stdout).toMatch(/pnpm task release all patch/)
  expect(result.stdout).toMatch(/pnpm task release registry --dry-run/)
  expect(result.stdout).toMatch(/pnpm build:registry/)
  expect(result.stdout).toMatch(/--registry/)
  expect(result.stdout).toMatch(/Inspect:\n {2}status\s+/m)
  expect(result.stdout).toMatch(/Develop:\n {2}test\s+/m)
  expect(result.stdout).toMatch(/Production:\n {2}adapters\s+/m)
})

it('release test help documents channels and the configured dev source', () => {
  const result = run(['release', 'test', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/pnpm task release test \[channels\.\.\.\]/)
  expect(result.stdout).not.toMatch(/--serve/)
  expect(result.stdout).not.toMatch(/--host <host>/)
  expect(result.stdout).not.toMatch(/--port <port>/)
  expect(result.stdout).toMatch(/cli, desktop, tui, adapters/)
  expect(result.stdout).toMatch(/pnpm task release test cli adapters/)
  expect(result.stdout).toMatch(/signed with a local dev key/)
  expect(result.stdout).toMatch(/source named dev/)
  expect(result.stdout).toMatch(/clara update --registry dev/)
  expect(result.stdout).toMatch(/pnpm task registry/)
  expect(result.stdout).toMatch(/Never deploy|never deploy/)
  expect(result.stdout).toMatch(/two newest dist\/test-release staging builds/)
})

it('registry help documents serve, build, channels, and the dev store', () => {
  const result = run(['registry', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(
    /pnpm task registry \[channels\.\.\.\] \[-b\|--build\] \[--build-only\]/
  )
  expect(result.stdout).toMatch(/--build/)
  expect(result.stdout).toMatch(/-b/)
  expect(result.stdout).toMatch(/--build-only/)
  expect(result.stdout).toMatch(/default all channels/)
  expect(result.stdout).toMatch(/pnpm task registry --build/)
  expect(result.stdout).toMatch(/pnpm task registry --build cli adapters/)
  expect(result.stdout).toMatch(/pnpm task registry --build-only cli adapters/)
  expect(result.stdout).toMatch(/dist\/dev-registry/)
  expect(result.stdout).toMatch(/configured `dev` source URL/)
  expect(result.stdout).toMatch(/pnpm task deploy registry/)
  expect(result.stdout).toMatch(/pnpm task release registry/)
  expect(result.stdout).toMatch(/never deploy/)
})

it('registry rejects channels without --build', () => {
  const result = run(['registry', 'cli'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/registry: pass channels only with --build/)
})

it('registry rejects unknown flags', () => {
  const result = run(['registry', '--bogus'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/registry:/)
})

it('registry --build validates channels before building', () => {
  const result = run(['registry', '--build', 'bogus'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/registry: unknown channel "bogus"/)
  expect(result.stderr).not.toMatch(/Building Clara command/)
})

it('registry --build-only validates channels before building and never serves', () => {
  const result = run(['registry', '--build-only', 'bogus'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/registry: unknown channel "bogus"/)
  expect(result.stderr).not.toMatch(/Building Clara command/)
  expect(result.stderr).not.toMatch(/Starting dev registry/)
})

it('registry fails before serving when the dev registry source is missing', () => {
  const configDir = mkdtempSync(join(tmpdir(), 'clara-registry-config-'))
  try {
    const result = run(['registry'], {
      env: { ...process.env, CLARA_CONFIG_DIR: configDir },
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/no registry source named "dev"/)
    expect(result.stderr).toMatch(/clara registry add dev/)
    expect(result.stderr).not.toMatch(/Starting dev registry/)
  } finally {
    rmSync(configDir, { recursive: true, force: true })
  }
})

it('registry fails before serving when no dev store has been built', () => {
  const configDir = mkdtempSync(join(tmpdir(), 'clara-registry-store-'))
  try {
    mkdirSync(configDir, { recursive: true })
    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({
        schemaVersion: 1,
        registries: {
          dev: { url: 'http://127.0.0.1:8799/v1', priority: 1000, trusted: true },
        },
      })
    )
    const result = run(['registry'], {
      env: { ...process.env, CLARA_CONFIG_DIR: configDir },
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/No dev store exists/)
    expect(result.stderr).toMatch(/pnpm task registry --build/)
    expect(result.stderr).not.toMatch(/Starting dev registry/)
  } finally {
    rmSync(configDir, { recursive: true, force: true })
  }
})

it('release test rejects unknown channels and flags before building', () => {
  const channel = run(['release', 'test', 'bogus'])
  expect(channel.status).toBe(2)
  expect(channel.stderr).toMatch(/unknown channel "bogus"/)
  const port = run(['release', 'test', '--port', '0'])
  expect(port.status).toBe(2)
  expect(port.stderr).toMatch(/release test:/)
  const serve = run(['release', 'test', '--serve'])
  expect(serve.status).toBe(2)
  expect(serve.stderr).toMatch(/--serve was moved to `pnpm task registry`/)
})

it('release test fails before building when the dev registry source is missing', () => {
  const configDir = mkdtempSync(join(tmpdir(), 'clara-release-test-config-'))
  try {
    const result = run(['release', 'test', 'cli'], {
      env: { ...process.env, CLARA_CONFIG_DIR: configDir },
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/no registry source named "dev"/)
    expect(result.stderr).toMatch(/clara registry add dev/)
    expect(result.stderr).not.toMatch(/Building Clara command/)
  } finally {
    rmSync(configDir, { recursive: true, force: true })
  }
})

it('release status help documents offline, JSON, check, and registry options', () => {
  const result = run(['release', 'status', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/published releases with main/)
  expect(result.stdout).toMatch(/--json/)
  expect(result.stdout).toMatch(/--offline/)
  expect(result.stdout).toMatch(/--verbose/)
  expect(result.stdout).toMatch(/--check/)
  expect(result.stdout).toMatch(/--ref <ref>/)
  expect(result.stdout).toMatch(/--repo <owner\/repo>/)
  expect(result.stdout).toMatch(/--registry <url>/)
  expect(result.stdout).toMatch(/--no-registry/)
  expect(result.stdout).toMatch(/GITHUB_TOKEN/)
  expect(result.stdout).toMatch(/docs and tests do not force a release/)
  expect(result.stdout).toMatch(/pnpm task release status --offline/)
})

it('release cli help documents the bump and release options', () => {
  const result = run(['release', 'cli', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/major\|minor\|patch/)
  expect(result.stdout).toMatch(/--version <semver>/)
  expect(result.stdout).toMatch(/--dry-run/)
  expect(result.stdout).toMatch(/--no-wait/)
  expect(result.stdout).toMatch(/--registry/)
  expect(result.stdout).toMatch(/pnpm task release cli patch/)
  expect(result.stdout).toMatch(/package-releases\.yml/)
})

it('release desktop help documents the bump and desktop tag', () => {
  const result = run(['release', 'desktop', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/major\|minor\|patch/)
  expect(result.stdout).toMatch(/desktop-v<version>/)
  expect(result.stdout).toMatch(/desktop-releases\.yml/)
  expect(result.stdout).toMatch(/pnpm task desktop package/)
  expect(result.stdout).toMatch(/--no-wait/)
  expect(result.stdout).toMatch(/--registry/)
})

it('release tui help documents the bump and terminal tag', () => {
  const result = run(['release', 'tui', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/major\|minor\|patch/)
  expect(result.stdout).toMatch(/tui-v<version>/)
  expect(result.stdout).toMatch(/tui-releases\.yml/)
  expect(result.stdout).toMatch(/pnpm task release tui major/)
  expect(result.stdout).toMatch(/--no-wait/)
  expect(result.stdout).toMatch(/--registry/)
})

it('release adapters help documents the bump, shared gate, and all kinds', () => {
  const result = run(['release', 'adapters', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/major\|minor\|patch/)
  expect(result.stdout).toMatch(/--kinds <list>/)
  expect(result.stdout).toMatch(/--yes/)
  expect(result.stdout).toMatch(/--shared <all\|selected>/)
  expect(result.stdout).toMatch(/--registry/)
  expect(result.stdout).toMatch(/pnpm task release adapters patch/)
  expect(result.stdout).toMatch(/pnpm task release adapters claude patch/)
  expect(result.stdout).toMatch(/adapter-<kind>-v<version>/)
})

it('release all help documents the single-commit flow', () => {
  const result = run(['release', 'all', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/major\|minor\|patch/)
  expect(result.stdout).toMatch(/--no-wait/)
  expect(result.stdout).toMatch(/--registry/)
  expect(result.stdout).toMatch(/pnpm task release all patch/)
  expect(result.stdout).not.toMatch(/--version/)
})

it('release registry help documents the recovery dispatch', () => {
  const result = run(['release', 'registry', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/--dry-run/)
  expect(result.stdout).toMatch(/--no-wait/)
  expect(result.stdout).toMatch(/pnpm task release registry --dry-run/)
})

it('desktop help lists every desktop workflow', () => {
  const result = run(['desktop', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/docker\s+Build Linux desktop bundles in Docker/)
  expect(result.stdout).toMatch(/package\s+Build this platform/)
  expect(result.stdout).toMatch(/reinstall\s+Build and install the desktop app/)
  expect(result.stdout).toMatch(/install\s+Install an existing desktop build/)
  expect(result.stdout).toMatch(/uninstall\s+Remove the installed desktop app/)
  expect(result.stdout).toMatch(/icons\s+Regenerate the desktop icon set/)
})

it('cli help lists reinstall, install, uninstall, and smoke', () => {
  const result = run(['cli', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/reinstall\s+Build, stop, install, and start/)
  expect(result.stdout).toMatch(/install\s+Install an existing packaged-command build/)
  expect(result.stdout).toMatch(/uninstall\s+Remove the installed packaged command/)
  expect(result.stdout).toMatch(/smoke\s+Build and smoke the packaged binary/)
})

it('tui help lists build, install, uninstall, smoke, and reinstall', () => {
  const result = run(['tui', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/build\s+Build the Bun clara-tui binary/)
  expect(result.stdout).toMatch(/install\s+Install an existing terminal build/)
  expect(result.stdout).toMatch(/uninstall\s+Remove the installed terminal client/)
  expect(result.stdout).toMatch(/smoke\s+Build and smoke the terminal binary/)
  expect(result.stdout).toMatch(/reinstall\s+Build and install the terminal client/)
})

it('tui reinstall dry-run prints the build and install plan', () => {
  const result = run(['tui', 'reinstall', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Would run:/)
  expect(result.stdout).toMatch(/pnpm tui:binary/)
  expect(result.stdout).toMatch(/pnpm task tui install --dry-run/)
})

it('hub help lists headless', () => {
  const result = run(['hub', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/headless\s+Build a headless hub archive/)
})

it('desktop docker help documents the version stamp', () => {
  const result = spawnSync(
    process.execPath,
    [join(root, 'apps', 'desktop', 'scripts', 'build-docker.mjs'), '--help'],
    { encoding: 'utf8' }
  )
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/--version <version>/)
  expect(result.stdout).toMatch(/apps\/desktop\/package\.json/)
})

it('icons help lists the render and desktop follow-up', () => {
  const result = run(['icons', '--help'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Regenerate the PWA, desktop, and docs icons/)
  expect(result.stdout).toMatch(/pnpm task icons/)
  expect(result.stdout).toMatch(/Remember:/)
  expect(result.stdout).toMatch(/pnpm task desktop icons/)
})

it('release cli patch dry-run plans the bump without touching the branch', () => {
  const current = readChannelVersion(root, 'cli')
  const next = bumpVersion(current, 'patch')
  const tag = tagFor('cli', next)
  const result = run(['release', 'cli', 'patch', '--dry-run'])

  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(new RegExp(`Current:\\s+${escapeRegex(current)}`))
  expect(result.stdout).toMatch(new RegExp(`Version:\\s+${escapeRegex(next)}`))
  expect(result.stdout).toMatch(new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  expect(result.stdout).toMatch(
    new RegExp(`apps/cli/package\\.json: ${escapeRegex(current)} -> ${escapeRegex(next)}`)
  )
  expect(result.stdout).toMatch(new RegExp(`chore\\(release\\): cli ${escapeRegex(next)}`))
  expect(result.stdout).toMatch(
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara ${escapeRegex(next)}"`)
  )
  expect(result.stdout).toMatch(/git push origin main/)
  expect(result.stdout).toMatch(new RegExp(`git push origin ${escapeRegex(tag)}`))
  expect(result.stdout).toMatch(/package-releases\.yml/)
  expect(result.stdout).toMatch(/gh run watch <run-id> --exit-status/)
  expect(result.stdout).toMatch(/Dry run: skipped origin\/main fetch/)
  expect(result.stdout).toMatch(/Remember:/)
  expect(result.stdout).toMatch(/pnpm build:registry/)
})

it('release desktop minor dry-run updates every desktop version file', () => {
  const current = readChannelVersion(root, 'desktop')
  const next = bumpVersion(current, 'minor')
  const tag = tagFor('desktop', next)
  const result = run(['release', 'desktop', 'minor', '--dry-run', '--no-wait'])

  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(new RegExp(`Version:\\s+${escapeRegex(next)}`))
  expect(result.stdout).toMatch(new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  expect(result.stdout).toMatch(/apps\/desktop\/package\.json:/)
  expect(result.stdout).toMatch(/apps\/desktop\/src-tauri\/tauri\.conf\.json:/)
  expect(result.stdout).toMatch(/apps\/desktop\/src-tauri\/Cargo\.toml:/)
  expect(result.stdout).toMatch(/apps\/desktop\/src-tauri\/Cargo\.lock:/)
  expect(result.stdout).toMatch(/chore\(release\): desktop /)
  expect(result.stdout).toMatch(
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara Desktop ${escapeRegex(next)}"`)
  )
  expect(result.stdout).toMatch(/desktop-releases\.yml/)
  expect(result.stdout).toMatch(/--no-wait: stop after pushing the tag/)
  expect(result.stdout).not.toMatch(/gh run watch <run-id>/)
})

it('release tui major dry-run plans the registry follow-up', () => {
  const current = readChannelVersion(root, 'tui')
  const next = bumpVersion(current, 'major')
  const tag = tagFor('tui', next)
  const result = run(['release', 'tui', 'major', '--dry-run', '--registry'])

  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(new RegExp(`Version:\\s+${escapeRegex(next)}`))
  expect(result.stdout).toMatch(new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  expect(result.stdout).toMatch(/apps\/tui\/package\.json:/)
  expect(result.stdout).toMatch(
    new RegExp(`git tag -a ${escapeRegex(tag)} -m "Clara Terminal ${escapeRegex(next)}"`)
  )
  expect(result.stdout).toMatch(/tui-releases\.yml/)
  expect(result.stdout).toMatch(/gh run watch <run-id> --exit-status/)
  expect(result.stdout).toMatch(/gh workflow run registry-releases\.yml/)
})

it('release cli dry-run accepts an exact --version', () => {
  const current = readChannelVersion(root, 'cli')
  const exact = compareVersions('1.0.0', current) > 0 ? '1.0.0' : bumpVersion(current, 'major')
  const tag = tagFor('cli', exact)
  const result = run(['release', 'cli', '--version', exact, '--dry-run'])

  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(new RegExp(`Current:\\s+${escapeRegex(current)}`))
  expect(result.stdout).toMatch(new RegExp(`Version:\\s+${escapeRegex(exact)}`))
  expect(result.stdout).toMatch(new RegExp(`Tag:\\s+${escapeRegex(tag)}`))
  expect(result.stdout).toMatch(new RegExp(`chore\\(release\\): cli ${escapeRegex(exact)}`))
})

it('release rejects both a bump level and --version', () => {
  const result = run(['release', 'cli', 'patch', '--version', '1.0.0', '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/pass either a bump level or --version, not both/)
})

it('release rejects a missing version selection', () => {
  const result = run(['release', 'cli', '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/pass major, minor, or patch, or --version <semver>/)
})

it('release rejects an invalid bump level', () => {
  const result = run(['release', 'cli', 'huge', '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/invalid bump level "huge"/)
})

it('release rejects a non-increasing exact version', () => {
  const current = readChannelVersion(root, 'cli')
  const result = run(['release', 'cli', '--version', current, '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/must be greater than current/)
})

it('release rejects a non-semver version', () => {
  const result = run(['release', 'cli', '--version', 'not-a-version', '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/Invalid version/)
})

it('release all patch dry-run lists every target and tag', () => {
  const result = run(['release', 'all', 'patch', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Channel:\s+all/)
  expect(result.stdout).toMatch(/Level:\s+patch/)

  for (const id of ['cli', 'desktop', 'tui', 'opencode', 'claude', 'pi', 'antigravity', 'codex']) {
    const next = nextVersion(id, 'patch')
    const tag = tagFor(id, next)
    expect(result.stdout).toMatch(
      new RegExp(
        `^ {2}${id}\\s+\\d+\\.\\d+\\.\\d+ -> ${escapeRegex(next)}\\s+${escapeRegex(tag)}$`,
        'm'
      )
    )
    expect(result.stdout).toMatch(new RegExp(`git tag -a ${escapeRegex(tag)}`))
  }
  expect(result.stdout).toMatch(/chore\(release\): all/)
  expect(result.stdout).toMatch(/node tools\/adapters\/release\.mjs --kind opencode/)
})

it('release all rejects an exact version', () => {
  const result = run(['release', 'all', '--version', '1.0.0', '--dry-run'])
  expect(result.status).toBe(2)
  expect(result.stderr).toMatch(/--version is not supported/)
})

it('release adapters keeps a subset with --shared=selected', () => {
  const next = nextVersion('claude', 'patch')
  const result = run([
    'release',
    'adapters',
    'patch',
    '--kinds',
    'claude',
    '--shared=selected',
    '--dry-run',
  ])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Kinds:\s+claude/)
  expect(result.stdout).toMatch(/adapter-claude-v/)
  expect(result.stdout).toMatch(new RegExp(`adapter-claude-v${escapeRegex(next)}`))
  expect(result.stdout).toMatch(/--shared=selected/)
  expect(result.stdout).not.toMatch(/adapter-opencode-v/)
})

it('release adapters exact version dry-run shows a single-kind plan', () => {
  const result = run([
    'release',
    'adapters',
    '--kinds',
    'claude',
    '--version',
    '1.0.0',
    '--shared=selected',
    '--dry-run',
  ])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Kinds:\s+claude/)
  expect(result.stdout).toMatch(/adapter-claude-v1\.0\.0/)
  expect(result.stdout).toMatch(/chore\(release\): claude adapter 1\.0\.0/)
  expect(result.stdout).not.toMatch(/adapter-pi-v/)
})

it('release adapters dry-run without a bump prints the passthrough invocation', () => {
  const result = run(['release', 'adapters', '--kinds', 'claude', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/node tools\/adapters\/release\.mjs --kinds claude --dry-run/)
  expect(result.stdout).toMatch(/No workflow was dispatched/)
})

it('release adapters accepts a positional adapter before the bump', () => {
  const result = run(['release', 'adapters', 'claude', 'patch', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Kinds:\s+claude/)
  expect(result.stdout).toMatch(/adapter-claude-v/)
  expect(result.stdout).not.toMatch(/adapter-opencode-v/)
})

it('release adapters accepts a positional adapter with an exact version', () => {
  const result = run(['release', 'adapters', 'claude', '--version', '1.0.0', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Kinds:\s+claude/)
  expect(result.stdout).toMatch(/adapter-claude-v1\.0\.0/)
})

it('release adapters translates a positional adapter for dev passthrough', () => {
  const result = run(['release', 'adapters', 'claude', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/node tools\/adapters\/release\.mjs --kind claude --dry-run/)
  expect(result.stdout).not.toMatch(/release\.mjs claude/)
})

it('release adapters rejects ambiguous positional arguments', () => {
  const reversed = run(['release', 'adapters', 'patch', 'claude', '--dry-run'])
  expect(reversed.status).toBe(2)
  expect(reversed.stderr).toMatch(/adapter name before the bump/)

  const duplicate = run([
    'release',
    'adapters',
    'claude',
    'patch',
    '--kinds',
    'claude',
    '--dry-run',
  ])
  expect(duplicate.status).toBe(2)
  expect(duplicate.stderr).toMatch(/either positionally or with --kind\/--kinds/)

  const unknown = run(['release', 'adapters', 'nope', 'patch', '--dry-run'])
  expect(unknown.status).toBe(2)
  expect(unknown.stderr).toMatch(/invalid argument "nope"/)
})

it('release registry dry-run prints the workflow dispatch', () => {
  const result = run(['release', 'registry', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Workflow:\s+registry-releases\.yml/)
  expect(result.stdout).toMatch(/gh workflow run registry-releases\.yml --ref main/)
  expect(result.stdout).toMatch(/gh run watch <run-id> --exit-status/)
})

it('cli reinstall dry-run prints the full plan without stopping the stack', () => {
  const result = run(['cli', 'reinstall', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Would run:/)
  expect(result.stdout).toMatch(/pnpm cli:build/)
  expect(result.stdout).toMatch(/clara stop/)
  expect(result.stdout).toMatch(/pnpm task cli install/)
  expect(result.stdout).toMatch(/clara start/)
})

it('cli reinstall dry-run respects --no-stop, --no-start, and --from', () => {
  const result = run([
    'cli',
    'reinstall',
    '--dry-run',
    '--no-stop',
    '--no-start',
    '--from',
    'apps/cli/dist/package/bun-linux-x64',
  ])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/Using existing build: apps\/cli\/dist\/package\/bun-linux-x64/)
  expect(result.stdout).not.toMatch(/clara stop/)
  expect(result.stdout).not.toMatch(/clara start/)
  expect(result.stdout).toMatch(
    /pnpm task cli install --from apps\/cli\/dist\/package\/bun-linux-x64/
  )
})

it('desktop reinstall dry-run never builds Docker', { skip: process.platform !== 'linux' }, () => {
  const result = run(['desktop', 'reinstall', '--dry-run'])
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toMatch(/pnpm task desktop docker/)
  expect(result.stdout).toMatch(/pnpm task desktop install --from dist\/desktop/)
})

it(
  'desktop reinstall --host dry-run uses the host build',
  { skip: process.platform !== 'linux' },
  () => {
    const result = run(['desktop', 'reinstall', '--host', '--dry-run'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toMatch(/pnpm desktop:build/)
    expect(result.stdout).toMatch(/apps\/desktop\/src-tauri\/target\/release/)
  }
)
