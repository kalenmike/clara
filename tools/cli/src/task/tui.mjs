// Build, install, and smoke-test the Clara terminal client from a checkout.

import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { fail, root, runNode, runPnpm } from '../lib/router.mjs'

const installScript = join(root, 'apps/tui/scripts/install.mjs')

const notes = [
  '`install` never builds; run `pnpm tui:binary` first.',
  '`reinstall` builds and installs the terminal client without touching the stack.',
]

function tuiBuild(args) {
  return runPnpm(['--filter', '@clara/tui', 'run', 'build:binary', ...args])
}

function tuiInstall(args) {
  return runNode(installScript, args)
}

function tuiUninstall(args) {
  return runNode(installScript, ['--uninstall', ...args])
}

function tuiSmoke(args) {
  return runPnpm(['--filter', '@clara/tui', 'run', 'smoke', ...args])
}

function parseReinstallArgs(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        from: { type: 'string' },
        'bin-dir': { type: 'string' },
        'no-build': { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    }).values
  } catch (error) {
    fail(`tui reinstall: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
}

function tuiReinstall(args) {
  const values = parseReinstallArgs(args)
  const installArgs = []
  if (values.from) installArgs.push('--from', values.from)
  if (values['bin-dir']) installArgs.push('--bin-dir', values['bin-dir'])

  if (values['dry-run']) {
    console.log('Would run:')
    if (!values['no-build']) console.log('  pnpm tui:binary')
    console.log(
      `  pnpm task tui install${installArgs.length ? ` ${installArgs.join(' ')}` : ''} --dry-run`
    )
    return 0
  }

  if (!values['no-build']) {
    const built = runPnpm(['tui:binary'])
    if (built !== 0) return built
  }
  return runNode(installScript, installArgs)
}

const tuiCommand = {
  name: 'tui',
  group: 'Terminal',
  summary: 'Build, install, smoke-test, or reinstall the Clara terminal client.',
  notes,
  examples: [
    'pnpm task tui build',
    'pnpm task tui install',
    'pnpm task tui reinstall --dry-run',
    'pnpm task tui smoke',
  ],
  commands: [
    {
      name: 'build',
      summary: 'Build the Bun clara-tui binary for the host',
      usage: '[--target <bun-target>] [--outfile <path>]',
      options: [
        { flags: '--target <bun-target>', description: 'Bun target to build' },
        { flags: '--outfile <path>', description: 'Write the binary somewhere else' },
      ],
      examples: ['pnpm task tui build', 'pnpm task tui build --target bun-darwin-arm64'],
      run: tuiBuild,
    },
    {
      name: 'install',
      summary: 'Install an existing terminal build for the current user',
      usage: '[--from <file|dir>] [--bin-dir <dir>] [--dry-run]',
      options: [
        { flags: '--from <file|dir>', description: 'Build to install instead of the host build' },
        { flags: '--bin-dir <dir>', description: 'Directory for the clara-tui link' },
        { flags: '--dry-run', description: 'Print the plan without writing anything' },
      ],
      run: tuiInstall,
    },
    {
      name: 'uninstall',
      summary: 'Remove the installed terminal client',
      usage: '[--purge] [--bin-dir <dir>]',
      options: [
        { flags: '--purge', description: 'Remove every installed terminal version' },
        { flags: '--bin-dir <dir>', description: 'Directory for the clara-tui link' },
      ],
      run: tuiUninstall,
    },
    {
      name: 'smoke',
      summary: 'Build and smoke the terminal binary',
      usage: '[--binary <path>]',
      options: [{ flags: '--binary <path>', description: 'Smoke an existing build' }],
      run: tuiSmoke,
    },
    {
      name: 'reinstall',
      summary: 'Build and install the terminal client',
      usage: '[--from <file|dir>] [--bin-dir <dir>] [--no-build] [--dry-run]',
      options: [
        {
          flags: '--from <file|dir>',
          description: 'Install an existing build instead of building',
        },
        { flags: '--bin-dir <dir>', description: 'Directory for the clara-tui link' },
        { flags: '--no-build', description: 'Install the existing host build without compiling' },
        { flags: '--dry-run', description: 'Print the plan without building or writing' },
      ],
      run: tuiReinstall,
    },
  ],
}

export { tuiCommand }
