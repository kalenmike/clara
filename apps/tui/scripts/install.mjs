#!/usr/bin/env node
// Install an existing `clara-tui` build for the current user, or remove it.
//
//   pnpm task tui install
//   pnpm task tui install --from apps/tui/dist/package/bun-linux-x64/clara-tui
//   pnpm task tui uninstall [--purge]
//
// The source is a build that already exists: `pnpm tui:binary` writes
// `apps/tui/dist/package/<bun-target>/clara-tui`. The script never builds. It
// writes the same version store and `tui.json` record as `clara interfaces tui install`,
// so `clara interfaces tui status`, `clara doctor`, and `clara uninstall` see it.

import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const windows = process.platform === 'win32'
const binaryName = windows ? 'clara-tui.exe' : 'clara-tui'
const linkMarker = 'rem Clara terminal launcher'

const help = `Install a built Clara terminal client for the current user.

Usage: pnpm task tui install [options]
       pnpm task tui uninstall [--purge]

Options:
  --from <file|dir>  Build to install (default: apps/tui/dist/package/${hostTarget()}/${binaryName})
  --bin-dir <dir>    Directory for the clara-tui link (default: ~/.local/bin)
  --dry-run          Print the plan without writing anything
  --uninstall        Remove the installed terminal client
  --purge            With --uninstall, also remove every terminal version
  -h, --help         Show this help

The build must already exist. Run \`pnpm tui:binary\` first.
`

function fail(message) {
  console.error(`tui install: ${message}`)
  process.exit(1)
}

function envPath(name) {
  const value = process.env[name]?.trim()
  return value ? resolve(value) : undefined
}

function expandHome(value) {
  return resolve(value.replace(/^~(?=$|\/|\\)/, homedir()))
}

function defaultBinDir() {
  if (windows) {
    const base = envPath('LOCALAPPDATA') ?? join(homedir(), 'AppData', 'Local')
    return join(base, 'Clara', 'bin')
  }
  return join(homedir(), '.local', 'bin')
}

function hostTarget() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  if (process.platform === 'darwin') return `bun-darwin-${arch}`
  if (process.platform === 'win32') return `bun-windows-${arch}`
  return `bun-linux-${arch}${isMusl() ? '-musl' : ''}`
}

function platformKey() {
  return hostTarget().replace(/^bun-/, '')
}

function isMusl() {
  if (existsSync('/etc/alpine-release')) return true
  const result = spawnSync('ldd', ['--version'], { encoding: 'utf8', timeout: 2_000 })
  return /musl/i.test(`${result.stdout ?? ''}${result.stderr ?? ''}`)
}

function parseArgs(argv) {
  const options = { from: '', binDir: '', uninstall: false, purge: false, dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[(index += 1)]
      if (next === undefined || next.startsWith('--')) fail(`${arg} needs a value`)
      return next
    }
    switch (arg) {
      case '--from':
        options.from = value()
        break
      case '--bin-dir':
        options.binDir = value()
        break
      case '--uninstall':
        options.uninstall = true
        break
      case '--purge':
        options.purge = true
        break
      case '--dry-run':
        options.dryRun = true
        break
      case '-h':
      case '--help':
        console.log(help)
        process.exit(0)
        break
      case '--':
        break
      default:
        fail(`unknown option ${arg}. Try --help.`)
    }
  }
  if (options.purge && !options.uninstall) fail('--purge only applies with --uninstall')
  return options
}

function resolvePaths(options) {
  const dataDir =
    envPath('CLARA_DATA_DIR') ??
    join(envPath('XDG_DATA_HOME') ?? join(homedir(), '.local', 'share'), 'clara')
  const configDir =
    envPath('CLARA_CONFIG_DIR') ??
    join(envPath('XDG_CONFIG_HOME') ?? join(homedir(), '.config'), 'clara')
  const binDir = options.binDir
    ? expandHome(options.binDir)
    : (envPath('CLARA_BIN_DIR') ?? defaultBinDir())
  return {
    dataDir,
    configDir,
    binDir,
    versionsDir: join(dataDir, 'tui', 'versions'),
    infoPath: join(configDir, 'tui.json'),
    linkPath: join(binDir, windows ? 'clara-tui.cmd' : 'clara-tui'),
  }
}

function readInfo(infoPath) {
  try {
    if (!existsSync(infoPath)) return undefined
    const value = JSON.parse(readFileSync(infoPath, 'utf8'))
    return value?.schemaVersion === 1 && typeof value.version === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

function resolveSource(from) {
  if (from) {
    const candidate = expandHome(from)
    if (!existsSync(candidate)) fail(`--from ${candidate} does not exist`)
    const binary = statSync(candidate).isDirectory() ? join(candidate, binaryName) : candidate
    if (!existsSync(binary)) {
      fail(`${candidate} does not contain ${binaryName}. Run \`pnpm tui:binary\` first.`)
    }
    return resolve(binary)
  }
  const built = join(packageRoot, 'dist', 'package', hostTarget(), binaryName)
  if (existsSync(built)) return built
  fail(
    `no ${hostTarget()} build in ${dirname(built)}. Run \`pnpm tui:binary\`, then install again.`
  )
}

function probeVersion(binary) {
  const result = spawnSync(binary, ['--version'], {
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, CLARA_TUI_NO_ALT_SCREEN: '1', NO_COLOR: '1' },
  })
  if (result.error) fail(`could not run ${binary}: ${result.error.message}`)
  if (result.status !== 0) fail(`${binary} --version exited ${result.status}`)
  const version = /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\b/.exec(
    result.stdout
  )?.[1]
  if (!version) fail(`${binary} --version printed no version: ${result.stdout.trim()}`)
  return version
}

function install(options, paths) {
  const source = resolveSource(options.from)
  const version = probeVersion(source)
  const target = join(paths.versionsDir, version, binaryName)

  console.log(`Source:  ${source}`)
  console.log(`Version: ${version}`)
  console.log(`Binary:  ${target}`)
  console.log(`Link:    ${paths.linkPath}`)

  if (options.dryRun) return

  mkdirSync(dirname(target), { recursive: true, mode: 0o700 })
  const temporary = `${target}.${process.pid}.tmp`
  copyFileSync(source, temporary)
  if (!windows) chmodSync(temporary, 0o755)
  renameSync(temporary, target)

  mkdirSync(paths.binDir, { recursive: true, mode: 0o755 })
  assertReplaceable(paths.linkPath)
  if (windows) {
    writeFileSync(paths.linkPath, `@echo off\r\n${linkMarker}\r\n"${target}" %*\r\n`, {
      mode: 0o755,
    })
  } else {
    rmSync(paths.linkPath, { force: true })
    symlinkSync(target, paths.linkPath)
  }

  mkdirSync(paths.configDir, { recursive: true, mode: 0o700 })
  const info = {
    schemaVersion: 1,
    version,
    platform: platformKey(),
    installedAt: new Date().toISOString(),
    path: target,
    link: paths.linkPath,
  }
  const infoTemp = `${paths.infoPath}.${process.pid}.tmp`
  writeFileSync(infoTemp, `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 })
  renameSync(infoTemp, paths.infoPath)

  console.log('')
  console.log(`Installed Clara Terminal ${version}. Run \`clara-tui\` or \`clara interfaces tui\`.`)
}

function uninstall(options, paths) {
  const info = readInfo(paths.infoPath)
  console.log(`Link:    ${paths.linkPath}`)
  if (info) console.log(`Version: ${info.version}`)
  if (options.dryRun) return 0

  if (info) {
    removeLink(paths.linkPath, info.path)
    rmSync(join(paths.versionsDir, info.version), { recursive: true, force: true })
    rmSync(paths.infoPath, { force: true })
  }
  if (options.purge) {
    rmSync(join(paths.dataDir, 'tui'), { recursive: true, force: true })
    rmSync(paths.infoPath, { force: true })
    console.log('Removed every terminal version.')
    return 0
  }
  for (const directory of [paths.versionsDir, dirname(paths.versionsDir)]) {
    try {
      if (readdirSync(directory).length === 0) rmdirSync(directory)
    } catch {
      // Another terminal version, or no directory, keeps it in place.
    }
  }
  if (!info) console.log('Clara Terminal is not installed.')
  else console.log(`Removed Clara Terminal ${info.version}.`)
  return 0
}

function assertReplaceable(path) {
  if (!existsSync(path)) return
  if (windows) {
    if (!readFileSync(path, 'utf8').includes(linkMarker)) {
      fail(`refusing to replace ${path}; it was not written by Clara`)
    }
    return
  }
  if (!lstatSync(path).isSymbolicLink()) {
    fail(`refusing to replace ${path}; it is not a Clara symlink`)
  }
}

function removeLink(path, source) {
  if (!existsSync(path)) return
  if (windows) {
    const text = readFileSync(path, 'utf8')
    if (!text.includes(linkMarker)) return
    rmSync(path, { force: true })
    return
  }
  try {
    if (!lstatSync(path).isSymbolicLink()) return
    if (source && resolve(readlinkSync(path)) !== resolve(source)) return
    rmSync(path, { force: true })
  } catch {
    // Leave a link that appeared between the check and removal.
  }
}

const options = parseArgs(process.argv.slice(2))
const paths = resolvePaths(options)
if (options.dryRun) console.log('Would run:')
if (options.uninstall) {
  process.exitCode = uninstall(options, paths)
} else {
  install(options, paths)
  process.exitCode = 0
}
