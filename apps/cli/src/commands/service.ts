import { optionalHubClient } from '../hub/api.ts'
import { resolvePaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import type { ServiceName } from '../ports.ts'
import {
  OPTIONAL_SERVICES,
  restartAll,
  restartServices,
  startAll,
  startServices,
  stopAll,
  stopServices,
  type OptionalServiceName,
} from '../lifecycle/index.ts'
import { followLogs } from '../service/logs.ts'
import { isServiceName, SPECS } from '../service/specs.ts'
import { collectStatusSnapshot } from '../status/collect.ts'
import { printServicesDetail, serviceEndpoint } from '../status/details.ts'
import { renderStatusOverview } from '../status/summary.ts'
import type { StatusSnapshot } from '../status/snapshot.ts'
import { detectRole, roleLabel } from '../state/role.ts'
import { logsGuard, stackGuard } from './role-guard.ts'
import { runRoutingCommand, renderRoutingHelp } from './routing.ts'
import { version } from '../version.ts'
import { bold, cyan, dim, green, red, yellow } from '../ui/color.ts'
import { warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { printLifecycleResult } from './lifecycle-output.ts'
import { openUrl } from './open.ts'

const SERVICES_HELP = `${bold('Clara services')}

Manage optional hub-host services and engine routing. hub-server itself is
managed by \`clara start|stop|restart\` and is not an optional service.

Usage:
  clara services status [--json]
  clara services start|stop|restart
  clara services <engine|lab|panel|web|voice> [start|stop|restart|status|log] [options]
  clara services panel --open
  clara services lab --open
  clara services web --open
  clara services engine routing show|set|clear [options]

Services:
  engine, lab, panel, web, voice

Options:
  --json       machine-readable snapshot (status)
  --open       open panel, lab, or web in a browser (not engine)
  --tail <n>   number of log lines to print first (default 80)
  --no-follow  print the log tail and exit`

export function renderServicesHelp(args: readonly string[] = []): string {
  if (args[0] === 'engine' && args[1] === 'routing') return renderRoutingHelp()
  const service = args.find((arg) => isServiceName(arg) && arg !== 'hub')
  if (service) {
    const canOpen = service !== 'engine' && service !== 'voice'
    const open = canOpen ? ' [--open]' : ''
    const options = [
      `  clara services ${service} start [--foreground]${open}`,
      `  clara services ${service} stop`,
      `  clara services ${service} restart`,
      `  clara services ${service} status [--json]${open}`,
      `  clara services ${service} log [--tail <n>] [--no-follow]`,
      ...(canOpen ? [`  clara services ${service} --open`] : []),
    ]
    return [
      `${bold(`Clara ${service} service`)}`,
      '',
      'Usage:',
      ...options,
      '',
      'Options:',
      '  --json       machine-readable snapshot (status)',
      ...(canOpen ? ['  --open       open the service in a browser'] : []),
      '  --tail <n>   number of log lines to print first (default 80)',
      '  --no-follow  print the log tail and exit',
    ].join('\n')
  }
  return SERVICES_HELP
}

type ParsedServiceArgs = {
  positionals: string[]
  flags: Set<string>
  options: Map<string, string>
}

const SERVICE_FLAGS = new Set(['--json', '--open', '--no-follow', '--foreground'])

function parseServiceArgs(args: readonly string[]): ParsedServiceArgs {
  const positionals: string[] = []
  const flags = new Set<string>()
  const options = new Map<string, string>()
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (!arg.startsWith('-')) {
      positionals.push(arg)
      continue
    }
    if (arg === '--tail') {
      const value = args[++index]
      if (!value) throw new Error('--tail needs a number')
      options.set('tail', value)
      continue
    }
    if (arg.startsWith('--tail=')) {
      options.set('tail', arg.slice('--tail='.length))
      continue
    }
    if (!SERVICE_FLAGS.has(arg)) throw new Error(`unknown option: ${arg}`)
    flags.add(arg)
  }
  return { positionals, flags, options }
}

function parsePositiveLines(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '80', 10)
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`invalid line count: ${value}`)
  return parsed
}

function parseCommandFlags(
  args: readonly string[],
  command: string,
  allowed: readonly string[]
): Set<string> {
  const allowedSet = new Set(allowed)
  const flags = new Set<string>()
  for (const arg of args) {
    if (arg.startsWith('-')) {
      if (!allowedSet.has(arg)) throw new Error(`unknown option: ${arg}`)
      flags.add(arg)
      continue
    }
    throw new Error(`${command} does not accept targets: ${arg}`)
  }
  return flags
}

function parseLogArgs(args: readonly string[]): { lines: number; follow: boolean } {
  let linesValue: string | undefined
  let follow = true
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--no-follow') {
      follow = false
      continue
    }
    if (arg === '--tail') {
      const value = args[++index]
      if (!value) throw new Error('--tail needs a number')
      linesValue = value
      continue
    }
    if (arg.startsWith('--tail=')) {
      linesValue = arg.slice('--tail='.length)
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`)
    throw new Error(`log does not accept targets: ${arg}`)
  }
  return { lines: parsePositiveLines(linesValue), follow }
}

export async function runStart(args: readonly string[]): Promise<number> {
  const flags = parseCommandFlags(args, 'start', ['--foreground'])
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'start')
  if (guard) {
    console.error(guard)
    return 1
  }
  const ports = resolvePorts()
  const foreground = flags.has('--foreground')
  const spin = foreground ? undefined : startSpinner('Starting Clara')
  try {
    const result = await startAll({
      paths,
      ports,
      foreground,
      ...(spin ? { onProgress: (message: string) => spin.update(message) } : {}),
    })
    if (result.ok) spin?.succeed('Clara is running')
    else spin?.fail('The Clara stack did not start.')
    return printLifecycleResult(result, paths)
  } catch (cause) {
    spin?.fail('The Clara stack did not start.')
    throw cause
  }
}

export async function runStop(args: readonly string[]): Promise<number> {
  parseCommandFlags(args, 'stop', [])
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'stop')
  if (guard) {
    console.error(guard)
    return 1
  }
  const ports = resolvePorts()
  const spin = startSpinner('Stopping Clara')
  try {
    const result = await stopAll({
      paths,
      ports,
      onProgress: (message: string) => spin.update(message),
    })
    if (result.ok) spin.succeed('Stopped the Clara stack.')
    else spin.fail('The Clara stack did not stop.')
    return printLifecycleResult(result, paths)
  } catch (cause) {
    spin.fail('The Clara stack did not stop.')
    throw cause
  }
}

export async function runRestart(args: readonly string[]): Promise<number> {
  const flags = parseCommandFlags(args, 'restart', ['--foreground'])
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'restart')
  if (guard) {
    console.error(guard)
    return 1
  }
  const ports = resolvePorts()
  const foreground = flags.has('--foreground')
  const spin = foreground ? undefined : startSpinner('Restarting Clara')
  try {
    const result = await restartAll({
      paths,
      ports,
      foreground,
      ...(spin ? { onProgress: (message: string) => spin.update(message) } : {}),
    })
    if (result.ok) spin?.succeed('Clara is running')
    else spin?.fail('The Clara stack did not restart.')
    return printLifecycleResult(result, paths)
  } catch (cause) {
    spin?.fail('The Clara stack did not restart.')
    throw cause
  }
}

export async function runStatus(args: readonly string[]): Promise<number> {
  const flags = parseCommandFlags(args, 'status', ['--json'])
  const snapshot = await collectStatusSnapshot()
  if (flags.has('--json')) {
    console.log(JSON.stringify(snapshot, null, 2))
    return 0
  }
  if (snapshot.role === 'adapter') {
    printRemoteStatus(snapshot)
    return 0
  }
  console.log(renderStatusOverview(snapshot))
  return 0
}

export async function runLog(args: readonly string[]): Promise<number> {
  const parsed = parseLogArgs(args)
  const paths = resolvePaths()
  const guard = logsGuard(detectRole(paths))
  if (guard) {
    console.error(guard)
    return 1
  }
  return followLogs({
    paths,
    services: ['hub'],
    lines: parsed.lines,
    follow: parsed.follow,
  })
}

export async function runServicesCommand(args: readonly string[]): Promise<number> {
  if (args.length === 0 || args[0] === 'help' || args[0] === '--help' || args[0] === '-h') {
    console.log(renderServicesHelp(args.slice(1)))
    return 0
  }
  if (args[0] === 'engine' && args[1] === 'routing') {
    return runRoutingCommand(args.slice(2))
  }
  const parsed = parseServiceArgs(args)
  if (parsed.positionals.length === 0) {
    console.log(renderServicesHelp())
    return 0
  }

  const first = parsed.positionals[0]
  const actions = new Set(['start', 'stop', 'restart', 'status', 'log'])
  if (actions.has(first)) {
    if (first !== 'log' && parsed.positionals.length > 1) {
      throw new Error(`unknown service target: ${parsed.positionals[1]}`)
    }
    if (parsed.flags.has('--open')) {
      console.error('--open needs a service name: panel, lab, or web.')
      return 2
    }
    if (parsed.flags.has('--foreground') && first !== 'start') {
      throw new Error('--foreground is only valid with start')
    }
    if (first === 'log') {
      return runGlobalServiceLog(parsed)
    }
    if (parsed.flags.has('--json') && first !== 'status') {
      throw new Error('--json is only valid with status')
    }
    if (first === 'status') {
      const snapshot = await collectStatusSnapshot()
      if (parsed.flags.has('--json')) console.log(JSON.stringify(snapshot, null, 2))
      else printServicesDetail(snapshot)
      return 0
    }
    return runAllOptionalServices(first as 'start' | 'stop' | 'restart', parsed)
  }

  if (!isServiceName(first) || first === 'hub') {
    throw new Error(`unknown service: ${first} (expected engine, lab, panel, web, voice)`)
  }
  const service = first as OptionalServiceName
  const maybeAction = parsed.positionals[1]
  if (parsed.positionals.length > 2) {
    throw new Error(`unknown service action: ${parsed.positionals[2]}`)
  }
  const action = maybeAction ?? (parsed.flags.has('--open') ? undefined : 'status')
  if (action !== undefined && !actions.has(action)) {
    throw new Error(`unknown service action: ${action}`)
  }
  if (parsed.flags.has('--open') && (service === 'engine' || service === 'voice')) {
    console.error(`--open is not supported for ${service}.`)
    return 2
  }
  if (parsed.flags.has('--json') && action !== 'status') {
    throw new Error('--json is only valid with status')
  }
  if (parsed.flags.has('--tail') || parsed.options.has('tail') || parsed.flags.has('--no-follow')) {
    if (action !== 'log') throw new Error('--tail and --no-follow are only valid with log')
  }
  if (parsed.flags.has('--foreground') && action !== 'start') {
    throw new Error('--foreground is only valid with start')
  }

  if (action === undefined) {
    await openService(service)
    return 0
  }
  if (action === 'start' || action === 'stop' || action === 'restart') {
    const hub = parsed.flags.has('--foreground') ? undefined : optionalHubClient()
    if (hub) {
      const spin = startSpinner(`${action} ${service}`)
      try {
        const response = await hub.client.services.action({ name: service, action })
        spin.succeed(`${service} ${action} complete.`)
        if (parsed.flags.has('--open')) {
          const row = response.services.find((item) => item.name === service)
          await openUrl(row?.reachable ? row.url : SPECS[service].url(resolvePorts()))
        }
        return 0
      } catch (cause) {
        spin.fail(`${service} did not ${action}.`)
        throw cause
      }
    }
  }
  if (action === 'log') {
    const paths = resolvePaths()
    const guard = logsGuard(detectRole(paths))
    if (guard) {
      console.error(guard)
      return 1
    }
    return followLogs({
      paths,
      services: [service],
      lines: parsePositiveLines(parsed.options.get('tail')),
      follow: !parsed.flags.has('--no-follow'),
    })
  }
  if (action === 'status') {
    const snapshot = await collectStatusSnapshot()
    if (parsed.flags.has('--json')) console.log(JSON.stringify(snapshot, null, 2))
    else printServicesDetail(snapshot, [service])
    if (parsed.flags.has('--open')) await openService(service, snapshot)
    return 0
  }
  const paths = resolvePaths()
  const ports = resolvePorts()
  const guard = stackGuard(detectRole(paths), `services ${service} ${action}`)
  if (guard) {
    console.error(guard)
    return 1
  }
  const spin = startSpinner(`${action} ${service}`)
  try {
    const result =
      action === 'start'
        ? await startServices({
            paths,
            ports,
            services: [service],
            foreground: parsed.flags.has('--foreground'),
          })
        : action === 'stop'
          ? await stopServices({ paths, ports, services: [service] })
          : await restartServices({ paths, ports, services: [service] })
    if (result.ok) spin.succeed(`${service} ${action} complete.`)
    else spin.fail(`${service} did not ${action}.`)
    const code = printLifecycleResult(result, paths)
    if (code === 0 && parsed.flags.has('--open')) await openService(service)
    return code
  } catch (cause) {
    spin.fail(`${service} did not ${action}.`)
    throw cause
  }
}

function runGlobalServiceLog(parsed: ParsedServiceArgs): Promise<number> {
  const paths = resolvePaths()
  const guard = logsGuard(detectRole(paths))
  if (guard) {
    console.error(guard)
    return Promise.resolve(1)
  }
  const selected = parsed.positionals.slice(1)
  const services: ServiceName[] =
    selected.length > 0 ? selected.map((name) => name as ServiceName) : [...OPTIONAL_SERVICES]
  for (const name of services) {
    if (!isServiceName(name) || name === 'hub') {
      throw new Error(`unknown service: ${name} (expected engine, lab, panel, web, voice)`)
    }
  }
  return followLogs({
    paths,
    services,
    lines: parsePositiveLines(parsed.options.get('tail')),
    follow: !parsed.flags.has('--no-follow'),
  })
}

async function runAllOptionalServices(
  action: 'start' | 'stop' | 'restart',
  parsed: ParsedServiceArgs
): Promise<number> {
  const hub =
    action === 'start' && parsed.flags.has('--foreground') ? undefined : optionalHubClient()
  if (hub) {
    const spin = startSpinner(`${action} optional services`)
    try {
      for (const name of OPTIONAL_SERVICES) {
        await hub.client.services.action({ name, action })
      }
      spin.succeed(`${action} complete.`)
      return 0
    } catch (cause) {
      spin.fail(`${action} failed.`)
      throw cause
    }
  }
  const paths = resolvePaths()
  const ports = resolvePorts()
  const guard = stackGuard(detectRole(paths), `services ${action}`)
  if (guard) {
    console.error(guard)
    return 1
  }
  const options = {
    paths,
    ports,
    services: [...OPTIONAL_SERVICES],
    ...(action === 'start' ? { foreground: parsed.flags.has('--foreground') } : {}),
  }
  const spin = startSpinner(`${action} optional services`)
  try {
    const result =
      action === 'start'
        ? await startServices(options)
        : action === 'stop'
          ? await stopServices(options)
          : await restartServices(options)
    if (result.ok) spin.succeed(`${action} complete.`)
    else spin.fail(`Some services did not ${action}.`)
    return printLifecycleResult(result, paths)
  } catch (cause) {
    spin.fail(`${action} failed.`)
    throw cause
  }
}

async function openService(service: OptionalServiceName, snapshot?: StatusSnapshot): Promise<void> {
  const current = snapshot ?? (await collectStatusSnapshot())
  const entry = current.services.find((item) => item.name === service)
  const url = entry && entry.reachable ? serviceEndpoint(entry) : SPECS[service].url(resolvePorts())
  openUrl(url)
}

function printRemoteStatus(snapshot: StatusSnapshot): void {
  console.log(bold(`Clara ${version()} · ${roleLabel('adapter')}`))
  console.log('')
  console.log(dim('This machine runs adapters. The Clara services run on the hub host.'))
  if (snapshot.hubs.length === 0) {
    console.log('')
    console.log(warn('No adapter has reported a hub connection yet.'))
    console.log(dim('Start one with `clara adapters start <kind>`.'))
  }
  for (const hub of snapshot.hubs) {
    console.log('')
    console.log(bold('HUB HOST'))
    console.log(`  ${'link'.padEnd(9)} ${cyan(hub.url)} ${linkState(hub)}`)
    if (hub.room) console.log(`  ${'room'.padEnd(9)} ${hub.room}`)
    if (hub.version) console.log(`  ${'version'.padEnd(9)} ${hub.version}`)
    if (hub.endpoints.web) {
      console.log(
        `  ${'web'.padEnd(9)} ${cyan(hub.endpoints.web)}${loopbackNote(hub.endpoints.web)}`
      )
    }
    if (hub.endpoints.hub) {
      console.log(`  ${'hub'.padEnd(9)} ${cyan(hub.endpoints.hub)} ${dim('(on hub host)')}`)
    }
    if (hub.endpoints.engine) {
      console.log(`  ${'engine'.padEnd(9)} ${cyan(hub.endpoints.engine)} ${dim('(on hub host)')}`)
    }
    if (hub.lastError && !hub.authenticated) {
      console.log(`  ${'error'.padEnd(9)} ${warn(hub.lastError)}`)
    }
    console.log(`  ${'adapters'.padEnd(9)} ${hub.adapters.join(', ')}`)
  }
  console.log('')
  console.log(bold('ADAPTERS'))
  for (const adapter of snapshot.adapters) {
    console.log(
      `  ${adapter.kind.padEnd(10)} ${adapter.state.padEnd(8)} ${adapter.device}${adapter.runtime ? `  ${adapter.runtime}` : ''}`
    )
  }
  console.log('')
  console.log(bold('DEVICES'))
  for (const device of snapshot.devices) {
    console.log(`  ${device.device.padEnd(10)} ${device.runtime}`)
  }
}

function linkState(hub: StatusSnapshot['hubs'][number]): string {
  if (hub.authenticated) return green('connected')
  if (hub.status === 'connected') return yellow('handshaking')
  if (hub.status === 'connecting') return yellow('connecting')
  if (hub.status === 'offline') return red('offline')
  return dim('stopped')
}

function loopbackNote(url: string): string {
  return isLoopbackUrl(url) ? dim(' (hub host only)') : ''
}

function isLoopbackUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}
