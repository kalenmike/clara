#!/usr/bin/env node
// Repository task lifecycle and checkout-only maintenance.
//
//   pnpm task checkout rebuild status --json
//   pnpm task checkout mcp status
//   pnpm task checkout lab check --json
//   pnpm task deploy web
//   pnpm task release status
//   pnpm task release cli --version 0.2.0
//   pnpm task desktop package
//   pnpm task cli reinstall
//   pnpm task hub headless
//   pnpm task registry --build
//   pnpm task icons
//   pnpm task sandbox start
//
// Developer worktree sessions are managed by the rig CLI. The checkout commands
// replace the retired `clara-dev` command for maintenance the installed `clara`
// cannot do, and the other groups own deploy, release, and artifact workflows.

import { join } from 'node:path'
import { runLabCheck } from './lib/dev-services.mjs'
import { rebuildCommand } from './lib/rebuild/command.mjs'
import { fail, main, renderHelp, renderSections, root, runNode } from './lib/router.mjs'
import { cliCommand } from './task/cli.mjs'
import { deployCommand } from './task/deploy.mjs'
import { desktopCommand } from './task/desktop.mjs'
import { hubCommand } from './task/hub.mjs'
import { iconsCommand } from './task/icons.mjs'
import { registryCommand } from './task/registry.mjs'
import { releaseCommand } from './task/release.mjs'
import { sandboxCommand } from './task/sandbox.mjs'
import { STANDARD_SCRIPT_GROUPS, standardScriptSections } from './task/scripts.mjs'
import { tuiCommand } from './task/tui.mjs'
function rebuild(args) {
  return runNode(join(root, 'tools/cli/src/commands/rebuild.mjs'), args)
}

function mcp(args, { path, tree }) {
  if (args[0] === 'help') {
    console.log(renderHelp(tree, path))
    return 0
  }
  return runNode(join(root, 'tools/cli/src/commands/install-mcp.mjs'), args)
}

function labCheck(args, { path, tree }) {
  if (args[0] === 'help') {
    console.log(renderHelp(tree, path))
    return 0
  }

  const options = {}
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--workspace' || arg === '--target' || arg === '--config') {
      const value = args[++index]
      if (!value) fail(`Missing value for ${arg}`, 2)
      if (arg === '--workspace') options.workspace = value
      else if (arg === '--target') options.target = value
      else options.config = value
    } else if (arg === '--json') {
      options.json = true
    } else {
      fail(`Unknown option for checkout lab check: ${arg}`, 2)
    }
  }
  return runLabCheck(options)
}

const checkout = {
  name: 'checkout',
  group: 'Checkout',
  summary: 'Checkout-only maintenance the installed clara command cannot do.',
  examples: [
    'pnpm task checkout rebuild status',
    'pnpm task checkout mcp status',
    'pnpm task checkout lab check --json',
  ],
  commands: [
    { ...rebuildCommand, run: rebuild },
    {
      name: 'mcp',
      summary: 'Install or remove the OpenCode MCP bridge from this checkout',
      usage: 'install|uninstall|status|config [--api] [--no-start]',
      options: [
        { flags: '--api', description: 'also register the read-only hub API MCP' },
        { flags: '--no-start', description: 'do not start the engine' },
      ],
      examples: [
        'pnpm task checkout mcp install',
        'pnpm task checkout mcp install --api',
        'pnpm task checkout mcp status',
      ],
      run: mcp,
    },
    {
      name: 'lab',
      summary: 'Validate package targets from this checkout',
      commands: [
        {
          name: 'check',
          summary: 'Compile a package target and report diagnostics',
          usage: '[--workspace <path>] [--target <ref>] [--config <path>] [--json]',
          options: [
            { flags: '--workspace <path>', description: 'workspace path' },
            { flags: '--target <ref>', description: 'package target' },
            { flags: '--config <path>', description: 'package config' },
            { flags: '--json', description: 'print machine-readable JSON' },
          ],
          examples: [
            'pnpm task checkout lab check',
            'pnpm task checkout lab check --target std:software/feature',
            'pnpm task checkout lab check --json',
          ],
          run: labCheck,
        },
      ],
    },
  ],
}

function showScripts(args) {
  if (args.length > 1) fail('Expected at most one script group.', 2)

  const filter = args[0]
  const sections = standardScriptSections(filter)
  if (sections.length === 0) {
    console.log(renderSections(standardScriptSections()).slice(1).join('\n'))
    console.log('')
    console.log(
      `No script group matched "${filter}". Filter by group name or prefix: ` +
        `${STANDARD_SCRIPT_GROUPS.map((group) => group.label).join(', ')}.`
    )
    return 2
  }

  console.log(renderSections(sections).slice(1).join('\n'))
  return 0
}

const scripts = {
  name: 'scripts',
  group: 'Reference',
  summary: 'Show grouped direct pnpm scripts',
  usage: '[group]',
  examples: ['pnpm task scripts', 'pnpm task scripts verify'],
  sections: standardScriptSections(),
  run: showScripts,
}

const developCommands = [
  checkout,
  registryCommand,
  desktopCommand,
  cliCommand,
  tuiCommand,
  hubCommand,
  iconsCommand,
  sandboxCommand,
].map((command) => ({ ...command, group: 'Develop' }))

const productionCommands = [deployCommand, releaseCommand].map((command) => ({
  ...command,
  group: 'Production',
}))

const task = {
  name: 'task',
  bin: 'pnpm task',
  summary: 'Repository tasks: develop locally, then deploy and release to production.',
  notes: [
    'The packaged `clara` command owns the installed stack.',
    'Develop commands stay local to the checkout and dev store; deploy and release affect production.',
    'Run `pnpm task <group> --help` for options and reminders.',
  ],
  examples: [
    'pnpm task registry --build',
    'pnpm task deploy web',
    'pnpm task release cli --version 0.2.0',
    'pnpm task desktop reinstall --dry-run',
  ],
  hideOptions: true,
  commands: [...developCommands, ...productionCommands, scripts],
}

await main(task)
