#!/usr/bin/env node
// Smoke the `clara-tui` binary: version, offline surface, and a clean exit.
//
//   node scripts/smoke.mjs [--binary <path>]
//
// Without --binary the script builds the host binary first. The release
// workflow passes the cross-built artifact so a native runner only drives it.

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const requested = arg('--binary')
const binary = requested ? resolve(requested) : defaultBinary()

if (!requested) {
  const built = spawnSync(process.execPath, [join(here, 'build-binary.mjs')], {
    cwd: packageRoot,
    stdio: 'inherit',
  })
  if (built.error) fail(built.error.message)
  if (built.status !== 0) process.exit(built.status ?? 1)
}

if (!existsSync(binary)) fail(`no binary at ${binary}`)
console.log(`Smoking ${binary}`)

const version = run(binary, ['--version'])
if (version.status !== 0) fail(`--version exited ${version.status}`)
const token = version.stdout.trim()
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(token)) {
  fail(`--version printed no version: ${token || version.stderr.trim()}`)
}

const selfCheck = run(binary, ['--self-check'])
if (selfCheck.status !== 0) {
  process.stdout.write(selfCheck.stdout)
  process.stderr.write(selfCheck.stderr)
  fail(`--self-check exited ${selfCheck.status}`)
}
if (!/Offline self-check passed\./.test(selfCheck.stdout)) {
  process.stdout.write(selfCheck.stdout)
  fail('--self-check did not report a pass')
}

console.log(`Terminal ${token} passed the offline smoke test.`)

function defaultBinary() {
  const executable = process.platform === 'win32' ? '.exe' : ''
  return join(packageRoot, 'dist', 'package', hostTarget(), `clara-tui${executable}`)
}

function hostTarget() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  if (process.platform === 'darwin') return `bun-darwin-${arch}`
  if (process.platform === 'win32') return `bun-windows-${arch}`
  return `bun-linux-${arch}${isMusl() ? '-musl' : ''}`
}

function isMusl() {
  if (existsSync('/etc/alpine-release')) return true
  const result = spawnSync('ldd', ['--version'], { encoding: 'utf8', timeout: 2_000 })
  return /musl/i.test(`${result.stdout ?? ''}${result.stderr ?? ''}`)
}

function run(command, args) {
  return spawnSync(command, args, {
    cwd: packageRoot,
    encoding: 'utf8',
    env: { ...process.env, CLARA_TUI_NO_ALT_SCREEN: '1', NO_COLOR: '1' },
    timeout: 30_000,
  })
}

function arg(name) {
  const inline = process.argv.find((value) => value.startsWith(`${name}=`))
  if (inline !== undefined) {
    const value = inline.slice(name.length + 1).trim()
    if (!value) fail(`${name} needs a value.`)
    return value
  }
  const index = process.argv.indexOf(name)
  if (index < 0) return undefined
  const value = process.argv[index + 1]
  if (!value || value.startsWith('--')) fail(`${name} needs a value.`)
  return value.trim()
}

function fail(message) {
  console.error(`clara-tui smoke: ${message}`)
  process.exit(1)
}
