// Build, install, and smoke-test the packaged `clara` command from a checkout.

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { fail, root, run, runNode, runPnpm } from '../lib/router.mjs'

const installScript = join(root, 'apps/cli/scripts/install.mjs')

const notes = [
  '`install` never builds; run `pnpm cli:build` first.',
  '`reinstall` builds, stops the stack, installs the new command, and starts it.',
]

function cliInstall(args) {
  return runNode(installScript, args)
}

function cliUninstall(args) {
  return runNode(installScript, ['--uninstall', ...args])
}

function cliSmoke(args) {
  return runPnpm(['--filter', '@clara/cli', 'run', 'smoke', ...args])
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

function defaultBuild() {
  const binary = process.platform === 'win32' ? 'clara.exe' : 'clara'
  return join(root, 'apps', 'cli', 'dist', 'package', hostTarget(), binary)
}

function resolveClara() {
  const resolver = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(resolver, ['clara'], { encoding: 'utf8' })
  const found = (result.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)[0]
  if (result.error || result.status !== 0 || !found) {
    fail('Install the packaged command first with `pnpm task cli install`.')
  }
  return found
}

function parseReinstallArgs(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        'no-stop': { type: 'boolean', default: false },
        'no-start': { type: 'boolean', default: false },
        from: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
      },
    }).values
  } catch (error) {
    fail(`cli reinstall: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
}

function cliReinstall(args) {
  const values = parseReinstallArgs(args)
  const from = values.from
  const installArgs = from ? ['--from', from] : []

  if (values['dry-run']) {
    console.log('Would run:')
    if (from) console.log(`  Using existing build: ${from}`)
    else console.log('  pnpm cli:build')
    if (!values['no-stop']) console.log('  clara stop')
    console.log(`  pnpm task cli install${from ? ` --from ${from}` : ''}`)
    if (!values['no-start']) console.log('  clara start')

    const buildExists = from ? existsSync(from) : existsSync(defaultBuild())
    if (buildExists) return runNode(installScript, [...installArgs, '--dry-run'])
    console.log('')
    console.log('No packaged command build found; skipping the installer dry-run.')
    return 0
  }

  const needsClara = !values['no-stop'] || !values['no-start']
  const clara = needsClara ? resolveClara() : undefined

  if (!from) {
    const built = runPnpm(['cli:build'])
    if (built !== 0) return built
  }

  let stopped = false
  if (!values['no-stop']) {
    const code = run(clara, ['stop'])
    if (code !== 0) console.error(`warning: clara stop exited ${code}; continuing.`)
    else stopped = true
  }

  const installed = runNode(installScript, installArgs)
  if (installed !== 0) {
    console.error(`error: pnpm task cli install exited ${installed}.`)
    if (stopped && !values['no-start']) {
      const restored = run(clara, ['start'])
      if (restored !== 0) console.error(`error: clara start exited ${restored}.`)
    }
    return installed
  }

  if (!values['no-start']) {
    const started = run(clara, ['start'])
    if (started !== 0) return started
  }

  console.log('')
  console.log('Reinstalled the packaged command. Run `clara status` to verify the stack.')
  return 0
}

const cliCommand = {
  name: 'cli',
  group: 'CLI',
  summary: 'Install, smoke-test, or reinstall the packaged `clara` command.',
  notes,
  examples: ['pnpm task cli reinstall', 'pnpm task cli install --dry-run', 'pnpm task cli smoke'],
  commands: [
    {
      name: 'reinstall',
      summary: 'Build, stop, install, and start the packaged command',
      usage: '[--no-stop] [--no-start] [--from <dir>] [--dry-run]',
      options: [
        { flags: '--no-stop', description: 'Do not stop the running stack' },
        { flags: '--no-start', description: 'Do not start the stack afterwards' },
        { flags: '--from <dir>', description: 'Install an existing build instead of building' },
        { flags: '--dry-run', description: 'Print the plan without building or stopping' },
      ],
      examples: [
        'pnpm task cli reinstall',
        'pnpm task cli reinstall --from apps/cli/dist/package/bun-linux-x64',
        'pnpm task cli reinstall --dry-run',
      ],
      notes: [
        'Use `--no-stop` or `--no-start` to leave the stack alone; `--from <dir>` installs an existing build instead of building.',
      ],
      run: cliReinstall,
    },
    {
      name: 'install',
      summary: 'Install an existing packaged-command build for the current user',
      usage: '[options]',
      run: cliInstall,
    },
    {
      name: 'uninstall',
      summary: 'Remove the installed packaged command',
      usage: '[--purge] [options]',
      run: cliUninstall,
    },
    {
      name: 'smoke',
      summary: 'Build and smoke the packaged binary',
      usage: '[options]',
      run: cliSmoke,
    },
  ],
}

export { cliCommand }
