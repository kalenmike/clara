import { main as hubMain } from '@clara/hub-server/main'
import { runMultiRunnerCommand } from '@clara/runner'
import { resolvePaths } from './paths.ts'
import { resolvePorts } from './ports.ts'
import { isServiceName } from './service/specs.ts'
import { runLogs, runRestart, runStart, runStatus, runStop } from './commands/service.ts'
import { runPair } from './commands/pair.ts'
import { runAdapters } from './commands/adapters.ts'
import { runInstallCommand } from './commands/install.ts'
import { runRegistryCommand } from './commands/registry.ts'
import { runDesktopCommand } from './commands/desktop.ts'
import { runTuiCommand } from './commands/tui.ts'
import { runRunnerCommand } from './commands/runner.ts'
import { runRoutingCommand } from './commands/routing.ts'
import { runSetupCommand, runUpdateCommand } from './commands/release.ts'
import { runDoctorCommand, runServiceCommand, runUninstallCommand } from './commands/maintenance.ts'
import { runSupervisor } from './supervisor/run.ts'
import { applyColorChoice, bold, cyan, dim } from './ui/color.ts'
import { buildId, commit, version } from './version.ts'

type Command = {
  name: string
  summary: string
  usage: string
  options?: { flags: string; description: string }[]
  run: (args: readonly string[]) => Promise<number>
}

export const commands: Command[] = [
  {
    name: 'start',
    summary: 'Start the local stack',
    usage: '[hub|engine|web|lab] [--foreground] [--open]',
    options: [
      { flags: '--foreground', description: 'run the supervisor in this terminal' },
      { flags: '--open', description: 'open the panel in a browser' },
    ],
    run: runStart,
  },
  {
    name: 'stop',
    summary: 'Stop the local stack',
    usage: '[hub|engine|web|lab]',
    run: runStop,
  },
  {
    name: 'restart',
    summary: 'Restart the local stack',
    usage: '[hub|engine|web|lab] [--open]',
    run: runRestart,
  },
  {
    name: 'status',
    summary: 'Show what is running',
    usage: '[hub|engine|web|lab] [--json] [--open]',
    options: [
      { flags: '--json', description: 'machine-readable output' },
      { flags: '--open', description: 'open the panel in a browser' },
    ],
    run: runStatus,
  },
  {
    name: 'ps',
    summary: 'Alias for status',
    usage: '[hub|engine|web|lab] [--json]',
    run: runStatus,
  },
  {
    name: 'logs',
    summary: 'Follow service logs',
    usage: '[hub|engine|web|lab] [--tail <n>] [--no-follow]',
    options: [
      { flags: '--tail <n>', description: 'number of lines to print first (default 80)' },
      { flags: '--no-follow', description: 'print the tail and exit' },
    ],
    run: runLogs,
  },
  {
    name: 'pair',
    summary: 'Print a pairing code',
    usage:
      'hub [--no-relay] [--no-qr] [--revoke-all|--revoke <id>] | adapter --harness <kind> [--transport local|relay|docker] [--ws-url <url>] [--install]',
    run: runPair,
  },
  {
    name: 'install',
    summary: 'Install a package from the registry',
    usage: '[<registry>/]<provider>/<section>/<product>[@<version>] [options]',
    options: [
      {
        flags: '--registry <id>',
        description: 'registry source: official, dev, or a configured id',
      },
      { flags: '--provider <id>', description: 'provider id, usually clara' },
      {
        flags: '--section <section>',
        description: 'core, interfaces, adapters, plugins, or themes',
      },
      { flags: '--target <target>', description: 'platform target such as linux-x64' },
      { flags: '--version <version>', description: 'exact version or range' },
      { flags: '--all', description: 'list every matching candidate and exit' },
      { flags: '--json', description: 'machine-readable output where supported' },
    ],
    run: runInstallCommand,
  },
  {
    name: 'registry',
    summary: 'Manage registry sources',
    usage: 'list|add|remove|check|enable|disable|set-priority [options]',
    options: [
      { flags: '--priority <n>', description: 'add: source priority; higher wins' },
      { flags: '--trusted', description: 'add: allow this source to shadow provider clara' },
      { flags: '--no-check', description: 'add: skip fetching the source index' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    run: runRegistryCommand,
  },
  {
    name: 'adapter',
    summary: 'Search, install, and manage harness adapters',
    usage: 'search|list|install|upgrade|remove|start|stop|status|logs|verify [options]',
    options: [
      { flags: '--json', description: 'machine-readable output where supported' },
      { flags: '--all', description: 'search: include shadowed candidates from other sources' },
      { flags: '--registry <id>', description: 'prefer or switch to one registry source' },
      { flags: '--target <target>', description: 'platform target such as linux-x64' },
      { flags: '--pair <code>', description: 'pair with an existing code instead of issuing one' },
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
    run: runAdapters,
  },
  {
    name: 'runner',
    summary: 'Manage the hub device script runner',
    usage:
      'start [--workspace <path>] [--foreground] | stop [--workspace <path>] | status [--workspace <path>] [--json] | logs [--tail <n>] [--no-follow]',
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
    run: runRunnerCommand,
  },
  {
    name: 'routing',
    summary: 'Manage engine routing defaults',
    usage:
      'show [--workspace <path>] [--json] | set --scope <type> [--scope-id <id>] [--adapter <kind>] [--provider <id>] [--model <id>] | clear --scope <type> [--scope-id <id>]',
    options: [
      { flags: '--workspace <path>', description: 'engine workspace to read or write' },
      {
        flags: '--scope <type>',
        description: 'workspace, space, project, package, pipeline, or step',
      },
      { flags: '--scope-id <id>', description: 'id for the selected scope' },
      { flags: '--step <path>', description: 'shorthand for --scope step --scope-id <path>' },
      { flags: '--adapter <kind>', description: 'harness adapter kind, for example opencode' },
      { flags: '--provider <id>', description: 'provider id' },
      { flags: '--model <id>', description: 'model id' },
      { flags: '--json', description: 'machine-readable output' },
    ],
    run: runRoutingCommand,
  },
  {
    name: 'setup',
    summary: 'Create the owner account and start Clara',
    usage: '[--non-interactive] [--local-only] [--no-service] [--no-start]',
    options: [
      { flags: '--username <name>', description: 'hub owner username' },
      { flags: '--password-stdin', description: 'read the owner password from stdin' },
      { flags: '--non-interactive', description: 'never prompt' },
      { flags: '--no-service', description: 'do not install a login service' },
      { flags: '--no-start', description: 'prepare only; do not start the stack' },
    ],
    run: runSetupCommand,
  },
  {
    name: 'desktop',
    summary: 'Install or manage the Clara desktop app',
    usage:
      'install [--registry <id>] [--version <v>] [--target <target>] [--bin-dir <dir>] [--optional] | status [--json] | uninstall [--purge]',
    options: [
      { flags: '--registry <id>', description: 'registry source to read' },
      { flags: '--base-url <url>', description: 'one-off registry source URL' },
      { flags: '--version <v>', description: 'install a specific desktop version' },
      { flags: '--target <target>', description: 'platform target such as linux-x64' },
      { flags: '--bin-dir <dir>', description: 'directory for the clara-desktop launcher' },
      { flags: '--optional', description: 'install: skip without error when no build exists' },
      { flags: '--json', description: 'status: machine-readable output' },
      { flags: '--purge', description: 'uninstall: also remove pairing and cached app data' },
    ],
    run: runDesktopCommand,
  },
  {
    name: 'tui',
    summary: 'Launch or manage the Clara terminal app',
    usage:
      '[-- <args>] | install [--registry <id>] [--version <v>] [--target <target>] [--bin-dir <dir>] [--optional] [--json] | status [--json] | uninstall [--purge]',
    options: [
      { flags: '--registry <id>', description: 'install: registry source to read' },
      { flags: '--base-url <url>', description: 'install: one-off registry source URL' },
      { flags: '--version <v>', description: 'install: a specific terminal version' },
      { flags: '--target <target>', description: 'install: platform target such as linux-x64' },
      { flags: '--bin-dir <dir>', description: 'directory for the clara-tui launcher' },
      { flags: '--optional', description: 'install: skip without error when no build exists' },
      { flags: '--json', description: 'install or status: machine-readable output' },
      { flags: '--purge', description: 'uninstall: remove every installed terminal version' },
    ],
    run: runTuiCommand,
  },
  {
    name: 'update',
    summary: 'Update or roll back the command',
    usage: '[--check] [--rollback] [--file <archive> --version <v>]',
    options: [
      { flags: '--check', description: 'report the available version and exit' },
      { flags: '--rollback', description: 'switch back to the previous version' },
      { flags: '--file <archive>', description: 'install a downloaded release archive' },
      { flags: '--version <v>', description: 'version of the archive passed to --file' },
      { flags: '--no-restart', description: 'leave the running stack on the old version' },
    ],
    run: runUpdateCommand,
  },
  {
    name: 'service',
    summary: 'Manage the login service',
    usage: 'install|uninstall|status|print',
    options: [{ flags: '--force', description: 'install from a source checkout' }],
    run: async (args) => runServiceCommand(args),
  },
  {
    name: 'doctor',
    summary: 'Show paths, versions, and service state',
    usage: '',
    run: runDoctorCommand,
  },
  {
    name: 'uninstall',
    summary: 'Remove the login service and local versions',
    usage: '[--purge] [--yes]',
    options: [
      { flags: '--purge', description: 'also remove config, data, and cache' },
      { flags: '--yes', description: 'do not ask for confirmation' },
    ],
    run: runUninstallCommand,
  },
  {
    name: 'version',
    summary: 'Print the command version',
    usage: '',
    run: async () => {
      console.log(`${version()} (${commit()}, build ${buildId()})`)
      return 0
    },
  },
]

const GLOBAL_OPTIONS = [
  { flags: '-h, --help', description: 'Show help' },
  { flags: '-v, --version', description: 'Print the command version' },
  { flags: '--color <auto|always|never>', description: 'Control colored output' },
  { flags: '--no-color', description: 'Disable colored output' },
]

export async function runCli(argv: readonly string[]): Promise<void> {
  const args = [...argv]
  const color = takeColor(args)
  if (color) applyColorChoice(color)

  if (args.length === 0 || args[0] === 'help' || args[0] === '--help' || args[0] === '-h') {
    console.log(renderHelp(args[1]?.startsWith('-') ? undefined : args[1]))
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
  if (name === '__hub') {
    await hubMain(args)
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
    console.log(renderHelp(command.name))
    return
  }
  process.exitCode = await command.run(args)
}

async function supervise(args: readonly string[]): Promise<number> {
  let services: string[] = []
  for (const arg of args) {
    if (arg.startsWith('--services=')) services = arg.slice('--services='.length).split(',')
    else if (arg === '--services') continue
    else if (!arg.startsWith('-')) services.push(arg)
  }
  const parsed = services.map((value) => value.trim()).filter((value) => isServiceName(value))
  return runSupervisor({ services: parsed, paths: resolvePaths(), ports: resolvePorts() })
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
  console.error(`unknown service: ${name ?? '(missing)'}`)
  return 2
}

function takeColor(args: string[]): 'auto' | 'always' | 'never' | undefined {
  let choice: 'auto' | 'always' | 'never' | undefined
  for (let index = args.length - 1; index >= 0; index--) {
    const arg = args[index]
    if (arg === '--no-color') {
      choice = 'never'
      args.splice(index, 1)
    } else if (arg?.startsWith('--color=')) {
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

export function renderHelp(commandName?: string): string {
  const command = commandName ? commands.find((item) => item.name === commandName) : undefined
  if (commandName && !command) {
    return `unknown command: ${commandName}\n\n${renderHelp()}`
  }

  if (command) {
    const lines = [
      command.summary,
      '',
      'Usage:',
      `  clara ${command.name} ${command.usage}`.trimEnd(),
    ]
    const options = [...(command.options ?? []), ...GLOBAL_OPTIONS]
    const width = Math.max(...options.map((option) => option.flags.length))
    lines.push('', 'Options:')
    for (const option of options)
      lines.push(`  ${option.flags.padEnd(width)}  ${option.description}`)
    return lines.join('\n')
  }

  const width = Math.max(...commands.map((item) => item.name.length))
  const lines = [
    `${bold('Clara')} — run the hub, engine, lab, and web client on this machine.`,
    '',
    'Usage:',
    '  clara <command> [options]',
    '',
    'Commands:',
    ...commands.map((item) => `  ${cyan(item.name.padEnd(width))}  ${item.summary}`),
    '',
    'Options:',
    ...GLOBAL_OPTIONS.map(
      (option) =>
        `  ${option.flags.padEnd(Math.max(...GLOBAL_OPTIONS.map((item) => item.flags.length)))}  ${option.description}`
    ),
    '',
    'Examples:',
    `  ${dim('clara start')}`,
    `  ${dim('clara ps')}`,
    `  ${dim('clara logs -f')}`,
    `  ${dim('clara pair hub')}`,
  ]
  return lines.join('\n')
}
