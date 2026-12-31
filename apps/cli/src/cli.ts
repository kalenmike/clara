import { renderYoloHelp, runYoloCommand } from './commands/yolo.ts'
import { runMultiRunnerCommand } from '@clara/runner'
import { resolvePaths } from './paths.ts'
import { resolvePorts } from './ports.ts'
import { superviseServices } from './supervisor/args.ts'
import {
  renderServicesHelp,
  runLog,
  runRestart,
  runServicesCommand,
  runStart,
  runStatus,
  runStop,
} from './commands/service.ts'
import { runAdapters, renderAdaptersHelp } from './commands/adapters.ts'
import { renderClientsHelp, runClientsCommand } from './commands/clients.ts'
import { renderDevicesHelp, runDevicesCommand } from './commands/devices.ts'
import { runInterfacesCommand, renderInterfacesHelp } from './commands/interfaces.ts'
import { renderFeaturesHelp, runFeaturesCommand } from './commands/features.ts'
import { renderCasesHelp, runCasesCommand } from './commands/cases.ts'
import { renderHistoryHelp, runHistoryCommand } from './commands/history.ts'
import { renderNetworkHelp, runNetworkCommand } from './commands/network.ts'
import { renderThreadsHelp, runThreadsCommand } from './commands/threads.ts'
import { renderRegistryHelp, runRegistryCommand } from './commands/registry.ts'
import { renderInstallHelp } from './commands/install.ts'
import { runRunnerCommand, renderRunnersHelp } from './commands/runner.ts'
import { runOnboardCommand } from './commands/onboard.ts'
import { runSetupCommand } from './commands/release.ts'
import { runUpdateCommand, runUpgradeCommand } from './commands/upgrade.ts'
import { runDoctorCommand, runUninstallCommand } from './commands/maintenance.ts'
import { runSupervisor } from './supervisor/run.ts'
import { applyColorChoice, bold, cyan } from './ui/color.ts'
import { buildId, commit, version } from './version.ts'

type CommandGroup = 'core' | 'subsystem'

type Command = {
  name: string
  group: CommandGroup
  summary: string
  usage: string
  options?: { flags: string; description: string }[]
  help?: (route: readonly string[]) => string
  run: (args: readonly string[]) => Promise<number>
}

const CORE_COMMANDS: Command[] = [
  {
    name: 'start',
    group: 'core',
    summary: 'Start the desired local composition',
    usage: '[--foreground]',
    options: [{ flags: '--foreground', description: 'run the supervisor in this terminal' }],
    run: runStart,
  },
  {
    name: 'stop',
    group: 'core',
    summary: 'Stop every local resource, preserving desired composition',
    usage: '',
    run: runStop,
  },
  {
    name: 'restart',
    group: 'core',
    summary: 'Restart the desired local composition',
    usage: '[--foreground]',
    options: [{ flags: '--foreground', description: 'run the supervisor in this terminal' }],
    run: runRestart,
  },
  {
    name: 'status',
    group: 'core',
    summary: 'Show running resources and version drift',
    usage: '[--json]',
    options: [{ flags: '--json', description: 'machine-readable output' }],
    run: runStatus,
  },
  {
    name: 'log',
    group: 'core',
    summary: 'Follow the hub-server log',
    usage: '[--tail <n>] [--no-follow]',
    options: [
      { flags: '--tail <n>', description: 'number of lines to print first (default 80)' },
      { flags: '--no-follow', description: 'print the tail and exit' },
    ],
    run: runLog,
  },
  {
    name: 'registry',
    group: 'core',
    summary: 'Manage registry sources and install packages',
    usage: 'list|add|remove|check|enable|disable|set-priority|install [options]',
    options: [
      { flags: '--priority <n>', description: 'add: source priority; higher wins' },
      { flags: '--trusted', description: 'add: allow this source to shadow provider clara' },
      { flags: '--no-check', description: 'add: skip fetching the source index' },
      {
        flags: '--registry <id>',
        description: 'install: registry source: official, dev, or a configured id',
      },
      { flags: '--provider <id>', description: 'install: provider id, usually clara' },
      {
        flags: '--section <section>',
        description: 'install: core, interfaces, adapters, plugins, or themes',
      },
      { flags: '--target <target>', description: 'install: platform target such as linux-x64' },
      { flags: '--version <version>', description: 'install: exact version or range' },
      { flags: '--all', description: 'install: list every matching candidate and exit' },
      { flags: '--json', description: 'machine-readable output where supported' },
    ],
    help: (route) => (route[0] === 'install' ? renderInstallHelp() : renderRegistryHelp()),
    run: runRegistryCommand,
  },
  {
    name: 'setup',
    group: 'core',
    summary: 'Create the owner account and start Clara',
    usage: '[--non-interactive] [--local-only] [--no-service] [--no-start]',
    options: [
      { flags: '--username <name>', description: 'hub owner username' },
      { flags: '--password-stdin', description: 'read the owner password from stdin' },
      { flags: '--token <token>', description: 'setup token when the hub requires one' },
      { flags: '--non-interactive', description: 'never prompt' },
      { flags: '--no-service', description: 'do not install a login service' },
      { flags: '--no-start', description: 'prepare only; do not start the stack' },
    ],
    run: runSetupCommand,
  },
  {
    name: 'onboard',
    group: 'core',
    summary: 'First-run setup for client apps on this machine (JSON)',
    usage: 'status|start|claim [--no-service]',
    options: [
      {
        flags: 'claim',
        description: 'read {"username","password","token"} from stdin, then create the owner',
      },
      { flags: '--no-service', description: 'claim: do not install a login service' },
    ],
    run: runOnboardCommand,
  },
  {
    name: 'update',
    group: 'core',
    summary: 'Check for available component updates',
    usage: '[--check] [--registry <id>] [--json]',
    options: [
      { flags: '--check', description: 'check only (retained for scripts)' },
      { flags: '--registry <id>', description: 'check against one configured registry source' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    run: runUpdateCommand,
  },
  {
    name: 'upgrade',
    group: 'core',
    summary: 'Upgrade core, interfaces, and adapters',
    usage:
      '[--registry <id>] [--no-restart] [--force] [--allow-downgrade] [--yes] [--json] | --rollback | --file <archive> --version <v>',
    options: [
      { flags: '--registry <id>', description: 'upgrade from a configured registry source' },
      { flags: '--no-restart', description: 'leave the running stack on the old core version' },
      { flags: '--force', description: 'upgrade core from an unpackaged checkout' },
      {
        flags: '--allow-downgrade',
        description: 'allow replacing components with an older active release',
      },
      { flags: '--yes', description: 'confirm a downgrade without prompting' },
      { flags: '--rollback', description: 'switch the core command back to the previous version' },
      { flags: '--file <archive>', description: 'install a downloaded core release archive' },
      { flags: '--version <v>', description: 'version of the archive passed to --file' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    run: runUpgradeCommand,
  },
  {
    name: 'doctor',
    group: 'core',
    summary: 'Show paths, versions, and service state',
    usage: '',
    run: runDoctorCommand,
  },
  {
    name: 'version',
    group: 'core',
    summary: 'Print the command version',
    usage: '',
    run: async () => {
      console.log(`${version()} (${commit()}, build ${buildId()})`)
      return 0
    },
  },
  {
    name: 'uninstall',
    group: 'core',
    summary: 'Remove the login service and local versions',
    usage: '[--purge] [--yes]',
    options: [
      { flags: '--purge', description: 'also remove config, data, and cache' },
      { flags: '--yes', description: 'do not ask for confirmation' },
    ],
    run: runUninstallCommand,
  },
]

const SUBSYSTEM_COMMANDS: Command[] = [
  {
    name: 'services',
    group: 'subsystem',
    summary: 'Manage optional services and engine routing',
    usage:
      'status [--json] | start|stop|restart | <engine|lab|panel|web> [start|stop|restart|status|log] [options]',
    options: [
      { flags: '--json', description: 'machine-readable snapshot (status)' },
      { flags: '--open', description: 'open panel, lab, or web in a browser' },
      { flags: '--tail <n>', description: 'number of log lines to print first (default 80)' },
      { flags: '--no-follow', description: 'print the log tail and exit' },
      { flags: '--foreground', description: 'run the supervisor in this terminal (start)' },
    ],
    help: renderServicesHelp,
    run: runServicesCommand,
  },
  {
    name: 'clients',
    group: 'subsystem',
    summary: 'Show paired clients and print browser pairing codes',
    usage: 'status [--json] | pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json]',
    options: [
      { flags: '--no-relay', description: 'pair: create a local-only code without the relay' },
      { flags: '--no-qr', description: 'pair: skip the pairing QR code' },
      { flags: '--cancel <id>', description: 'pair: cancel a pairing code' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    help: renderClientsHelp,
    run: runClientsCommand,
  },
  {
    name: 'devices',
    group: 'subsystem',
    summary: 'Show observed devices and manage paired client devices',
    usage:
      'status [--json] | list [--json] | alias <id> [<name> | --clear] [--json] | revoke <id> | revoke --all | purge <id>',
    options: [
      { flags: '--all', description: 'revoke: revoke every paired client device' },
      { flags: '--clear', description: 'alias: clear the device alias' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    help: renderDevicesHelp,
    run: runDevicesCommand,
  },
  {
    name: 'adapters',
    group: 'subsystem',
    summary: 'Search, install, and manage harness adapters',
    usage: 'search|list|install|pair|upgrade|remove|start|stop|restart|status|<kind> ... [options]',
    options: [
      { flags: '--json', description: 'machine-readable output where supported' },
      { flags: '--all', description: 'search: include shadowed candidates from other sources' },
      { flags: '--registry <id>', description: 'prefer or switch to one registry source' },
      { flags: '--target <target>', description: 'platform target such as linux-x64' },
      { flags: '--pair <code>', description: 'pair with an existing code instead of issuing one' },
      { flags: '--cancel <id>', description: 'pair: cancel an adapter pairing code' },
      { flags: '--transport <mode>', description: 'local, relay, or docker when issuing a code' },
      { flags: '--ws-url <url>', description: 'direct hub WebSocket URL for local or docker' },
      { flags: '--from <path>', description: 'install a built adapter package or dist directory' },
      {
        flags: '--container <name>',
        description: 'record an adapter that runs in a Docker container',
      },
      {
        flags: '--reuse-pairing',
        description: 'reinstall with the saved pairing instead of enrolling',
      },
      { flags: '--no-start', description: 'install without starting the adapter' },
      { flags: '--force', description: 'stage and install again even when the version matches' },
      { flags: '--mcp', description: 'register the MCP bridge during install' },
      { flags: '--no-runner', description: 'skip the shared script runner' },
      { flags: '--no-binding', description: 'skip the harness binding' },
      { flags: '--no-service', description: 'write config without installing a user service' },
      {
        flags: '--directory <path>',
        description: 'verify: directory whose native sessions to read',
      },
      { flags: '--write', description: 'verify: create and remove a scratch native session' },
      { flags: '--purge', description: 'remove adapter credentials with the install' },
    ],
    help: renderAdaptersHelp,
    run: runAdapters,
  },
  {
    name: 'interfaces',
    group: 'subsystem',
    summary: 'Manage the desktop and terminal interfaces',
    usage:
      'desktop install|upgrade|status|uninstall | tui [-- <args>] | tui install|upgrade|status|uninstall [options]',
    options: [
      { flags: '--registry <id>', description: 'registry source to read' },
      { flags: '--base-url <url>', description: 'one-off registry source URL' },
      { flags: '--version <v>', description: 'install a specific version' },
      { flags: '--target <target>', description: 'platform target such as linux-x64' },
      { flags: '--bin-dir <dir>', description: 'directory for the launcher' },
      { flags: '--optional', description: 'skip without error when no build exists' },
      { flags: '--json', description: 'machine-readable output' },
      { flags: '--purge', description: 'uninstall: remove installed data' },
    ],
    help: renderInterfacesHelp,
    run: runInterfacesCommand,
  },
  {
    name: 'runners',
    group: 'subsystem',
    summary: 'Manage the hub device script runner',
    usage:
      'start [--workspace <path>] [--foreground] | stop [--workspace <path>] | restart | status [--workspace <path>] [--json] | log [--tail <n>] [--no-follow]',
    options: [
      {
        flags: '--workspace <path>',
        description: 'workspace to add, disable, or filter status to',
      },
      { flags: '--foreground', description: 'run the hub consumer manager in this terminal' },
      { flags: '--json', description: 'machine-readable status' },
      { flags: '--tail <n>', description: 'number of log lines to print first (default 80)' },
      { flags: '--no-follow', description: 'print the log tail and exit' },
    ],
    help: renderRunnersHelp,
    run: runRunnerCommand,
  },
  {
    name: 'features',
    group: 'subsystem',
    summary: 'Read or change the hub feature switches',
    usage: '[--json] | <harness|local|relay|push> <on|off> [--json]',
    options: [{ flags: '--json', description: 'machine-readable output' }],
    help: renderFeaturesHelp,
    run: runFeaturesCommand,
  },
  {
    name: 'yolo',
    group: 'subsystem',
    summary: 'Approve every permission request without asking',
    usage: '[status|on|off] [--json]',
    options: [{ flags: '--json', description: 'machine-readable output' }],
    help: renderYoloHelp,
    run: runYoloCommand,
  },
  {
    name: 'network',
    group: 'subsystem',
    summary: 'Control hub connectivity, configuration, and traffic',
    usage: 'status|offline|online|config|relay|push|monitoring|traffic|sync [options]',
    options: [
      { flags: '--json', description: 'machine-readable output' },
      { flags: '--yes', description: 'confirm a destructive action without prompting' },
      { flags: '--token-stdin', description: 'read a secret token from stdin' },
    ],
    help: renderNetworkHelp,
    run: runNetworkCommand,
  },
  {
    name: 'history',
    group: 'subsystem',
    summary: 'Manage retained thread history settings and clearing',
    usage: '[--json] | set [on|off] [options] | clear [--thread <id>] [--yes] [--json]',
    options: [
      { flags: '--yes', description: 'do not ask for confirmation' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    help: renderHistoryHelp,
    run: runHistoryCommand,
  },
  {
    name: 'cases',
    group: 'subsystem',
    summary: 'Create or revoke thread-scoped agent credentials for Case logs',
    usage: 'agent-token create --harness <id> --thread <id> --name <name> | revoke <tokenID>',
    options: [{ flags: '--json', description: 'machine-readable output' }],
    help: renderCasesHelp,
    run: runCasesCommand,
  },
  {
    name: 'threads',
    group: 'subsystem',
    summary: 'Show the read-only cross-harness thread monitor',
    usage: '[--harness <id>] [--running] [--archived] [--search <text>] [--limit <n>] [--json]',
    options: [{ flags: '--json', description: 'machine-readable output' }],
    help: renderThreadsHelp,
    run: runThreadsCommand,
  },
]

export const commands: Command[] = [...CORE_COMMANDS, ...SUBSYSTEM_COMMANDS]

const GLOBAL_OPTIONS = [
  { flags: '-h, --help', description: 'Show help' },
  { flags: '-v, --version', description: 'Print the command version' },
  { flags: '--color <auto|always|never>', description: 'Control colored output' },
]

export async function runCli(argv: readonly string[]): Promise<void> {
  const args = [...argv]
  const color = takeColor(args)
  if (color) applyColorChoice(color)

  if (args.length === 0 || args[0] === 'help' || args[0] === '--help' || args[0] === '-h') {
    if (args[0] === 'help' && args[1] && !args[1].startsWith('-')) {
      console.log(renderHelp(args[1], args.slice(2)))
    } else {
      console.log(renderHelp(args[1]?.startsWith('-') ? undefined : args[1]))
    }
    return
  }
  if (args[0] === '-v' || args[0] === '--version') {
    console.log(`${version()} (${commit()}, build ${buildId()})`)
    return
  }

  const name = args.shift() ?? ''
  if (name === '__supervise') {
    process.exitCode = await supervise(args)
    return
  }
  if (name === '__runner') {
    await runMultiRunnerCommand(args, { name: 'cli' })
    return
  }
  if (name === '__runner-manager') {
    const { serveRunnerManager } = await import('./serve/runner-manager.ts')
    process.exitCode = await serveRunnerManager(resolvePaths())
    return
  }
  if (name === '__serve') {
    process.exitCode = await serve(args[0])
    return
  }

  const command = commands.find((item) => item.name === name)
  if (!command) {
    console.error(`unknown command: ${name}`)
    console.log(renderHelp())
    process.exitCode = 2
    return
  }
  if (args.includes('--help') || args.includes('-h')) {
    const route = args.filter((arg) => arg !== '--help' && arg !== '-h')
    console.log(renderHelp(command.name, route))
    return
  }
  process.exitCode = await command.run(args)
}

async function serve(name: string | undefined): Promise<number> {
  if (name === 'hub') {
    await (await import('./serve/hub.ts')).serveHub()
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  }
  if (name === 'engine') {
    await (await import('./serve/engine.ts')).serveEngine()
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  }
  if (name === 'web') {
    await (await import('./serve/web.ts')).serveWeb()
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  }
  if (name === 'lab') {
    await (await import('./serve/lab.ts')).serveLab()
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  }
  if (name === 'panel') {
    await (await import('./serve/panel.ts')).servePanel()
    return typeof process.exitCode === 'number' ? process.exitCode : 0
  }
  console.error(`unknown service: ${name ?? '(missing)'}`)
  return 2
}

async function supervise(args: readonly string[]): Promise<number> {
  return runSupervisor({
    services: superviseServices(args),
    paths: resolvePaths(),
    ports: resolvePorts(),
  })
}

function takeColor(args: string[]): 'auto' | 'always' | 'never' | undefined {
  let choice: 'auto' | 'always' | 'never' | undefined
  for (let index = args.length - 1; index >= 0; index--) {
    const arg = args[index]
    if (arg?.startsWith('--color=')) {
      const value = arg.slice('--color='.length)
      if (value === 'auto' || value === 'always' || value === 'never') choice = value
      args.splice(index, 1)
    } else if (arg === '--color') {
      const value = args[index + 1]
      if (value === 'auto' || value === 'always' || value === 'never') {
        choice = value
        args.splice(index, 2)
      }
    }
  }
  return choice
}

export function renderHelp(commandName?: string, route: readonly string[] = []): string {
  const command = commandName ? commands.find((item) => item.name === commandName) : undefined
  if (commandName && !command) {
    return `unknown command: ${commandName}\n\n${renderHelp()}`
  }

  if (command) {
    if (command.help) return command.help(route)
    const lines = [
      command.summary,
      '',
      'Usage:',
      `  clara ${command.name} ${command.usage}`.trimEnd(),
    ]
    const options = [...(command.options ?? []), ...GLOBAL_OPTIONS]
    const width = Math.max(...options.map((option) => option.flags.length))
    if (options.length > 0) {
      lines.push('', 'Options:')
      for (const option of options)
        lines.push(`  ${option.flags.padEnd(width)}  ${option.description}`)
    }
    return lines.join('\n')
  }

  const nameWidth = Math.max(...commands.map((item) => item.name.length))
  const renderGroup = (title: string, items: readonly Command[]): string[] => [
    `${bold(title)}:`,
    ...items.map((item) => `  ${cyan(item.name.padEnd(nameWidth))}  ${item.summary}`),
  ]
  const lines = [
    `${bold('Clara')} — run the hub, engine, lab, and web client on this machine.`,
    '',
    'Usage:',
    '  clara <command> [options]',
    '',
    ...renderGroup('Core hub-server', CORE_COMMANDS),
    '',
    ...renderGroup('Subsystems', SUBSYSTEM_COMMANDS),
    '',
    'Options:',
    ...GLOBAL_OPTIONS.map(
      (option) =>
        `  ${option.flags.padEnd(Math.max(...GLOBAL_OPTIONS.map((item) => item.flags.length)))}  ${option.description}`
    ),
  ]
  return lines.join('\n')
}
