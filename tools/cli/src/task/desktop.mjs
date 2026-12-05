// Build, install, and manage the Clara desktop app from a checkout.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { fail, root, runNode, runPnpm } from '../lib/router.mjs'

const installScript = join(root, 'apps/desktop/scripts/install.mjs')

const notes = [
  '`docker` builds Linux bundles only; `package` builds this platform’s installers.',
  '`reinstall` is Linux-only and never builds Docker in `--dry-run`.',
]

function desktopScript(script, args) {
  return runPnpm(['--filter', '@clara/desktop', 'run', script, ...args])
}

function desktopDocker(args) {
  return desktopScript('build:docker', args)
}

function desktopPackage(args) {
  return desktopScript('build:release', args)
}

function desktopInstall(args) {
  return runNode(installScript, args)
}

function desktopUninstall(args) {
  return runNode(installScript, ['--uninstall', ...args])
}

function desktopIcons() {
  return desktopScript('icons', [])
}

function hasDesktopBuild(source) {
  const directory = join(root, source)
  return (
    existsSync(join(directory, 'clara-desktop')) &&
    existsSync(join(directory, 'clara-adapter-host'))
  )
}

function parseReinstallArgs(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        host: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    }).values
  } catch (error) {
    fail(`desktop reinstall: ${error instanceof Error ? error.message : String(error)}`, 2)
  }
}

function desktopReinstall(args) {
  if (process.platform !== 'linux') {
    fail(
      'Desktop reinstall is Linux-only. Use `pnpm task desktop package` and the platform installer on macOS or Windows.'
    )
  }

  const values = parseReinstallArgs(args)
  const source = values.host ? 'apps/desktop/src-tauri/target/release' : 'dist/desktop'
  const build = values.host ? 'pnpm desktop:build' : 'pnpm task desktop docker'
  const install = `pnpm task desktop install --from ${source}`

  if (values['dry-run']) {
    console.log('Would run:')
    console.log(`  ${build}`)
    console.log(`  ${install} --dry-run`)
    if (hasDesktopBuild(source)) return runNode(installScript, ['--from', source, '--dry-run'])
    console.log('')
    console.log('No desktop build found; skipping the installer dry-run.')
    return 0
  }

  console.log(`Building: ${build}`)
  const built = values.host ? runPnpm(['desktop:build']) : desktopDocker([])
  if (built !== 0) return built

  console.log(`Installing: ${install}`)
  return runNode(installScript, ['--from', source])
}

const desktopCommand = {
  name: 'desktop',
  group: 'Desktop',
  summary: 'Build, install, and manage the Clara desktop app.',
  notes,
  examples: [
    'pnpm task desktop docker',
    'pnpm task desktop package',
    'pnpm task desktop reinstall --dry-run',
    'pnpm task desktop install --from dist/desktop',
  ],
  commands: [
    {
      name: 'docker',
      summary: 'Build Linux desktop bundles in Docker',
      usage: '[options]',
      run: desktopDocker,
    },
    {
      name: 'package',
      summary: 'Build this platform’s release installers',
      usage: '[options]',
      run: desktopPackage,
    },
    {
      name: 'reinstall',
      summary: 'Build and install the desktop app (Linux)',
      usage: '[--host] [--dry-run]',
      options: [
        {
          flags: '--host',
          description: 'Build on this host instead of in Docker',
        },
        {
          flags: '--dry-run',
          description: 'Print the build and install plan without building',
        },
      ],
      examples: [
        'pnpm task desktop reinstall',
        'pnpm task desktop reinstall --host',
        'pnpm task desktop reinstall --dry-run',
      ],
      notes: [
        'Default builds in Docker and installs from `dist/desktop`; `--host` uses `pnpm desktop:build` and the Tauri target.',
      ],
      run: desktopReinstall,
    },
    {
      name: 'install',
      summary: 'Install an existing desktop build for the current user',
      usage: '[options]',
      run: desktopInstall,
    },
    {
      name: 'uninstall',
      summary: 'Remove the installed desktop app',
      usage: '[--purge] [options]',
      run: desktopUninstall,
    },
    {
      name: 'icons',
      summary: 'Regenerate the desktop icon set',
      usage: '[options]',
      run: desktopIcons,
    },
  ],
}

export { desktopCommand }
