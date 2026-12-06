import { PROTOCOL_VERSION } from '@clara/shared-types/protocol'
import { hostname as osHostname } from 'node:os'
import { isAlive, liveConsumers, readManagedRunner } from '@clara/runner'
import { resolvePaths } from '../paths.ts'
import { resolvePorts, type Ports } from '../ports.ts'
import type { ServiceName } from '../ports.ts'
import {
  defaultServices,
  liveState,
  logTail,
  resolveServices,
  restartStack,
  startStack,
  statusStack,
  type ServiceStatus,
  type StatusReport,
} from '../service/lifecycle.ts'
import { stopStack, waitForStackStop } from '../service/stop.ts'
import { controlServices } from '../service/control.ts'
import { followLogs } from '../service/logs.ts'
import { isServiceName, SPECS } from '../service/specs.ts'
import { readServicesState } from '../state/services.ts'
import type { ControlResult } from '../state/control.ts'
import { endpointNote, statusColumns, versionNote } from '../service/status-view.ts'
import { adapterListReport } from './adapters.ts'
import { printStatusExtras, statusDeviceJson, type LocalDeviceStatus } from './status-extras.ts'
import { readHubRunnerControl } from '../runner/hub-control.ts'
import { readPairedAdapters, type PairedAdapterStatus } from '@clara/hub-server/status'
import { adapterHubLinks, type AdapterHubLink } from '../adapters/hubs.ts'
import { detectRole, roleLabel, type ClaraRole } from '../state/role.ts'
import { logsGuard, stackGuard } from './role-guard.ts'
import { engineRunnerReport, type EngineRunnerReport } from '../state/runner.ts'
import { version } from '../version.ts'
import { bold, cyan, dim, green, red, yellow } from '../ui/color.ts'
import { formatDuration, success, warn } from '../ui/index.ts'
import { startSpinner } from '../ui/spinner.ts'
import { renderTable } from '../ui/table.ts'
import { openUrl } from './open.ts'

type Parsed = {
  services: ServiceName[]
  explicit: boolean
  flags: Set<string>
  options: Map<string, string>
}

const SERVICE_FLAGS = new Set([
  '--foreground',
  '--open',
  '--json',
  '--follow',
  '--no-follow',
  '--force',
])

function parse(args: readonly string[]): Parsed {
  const services: string[] = []
  const flags = new Set<string>()
  const options = new Map<string, string>()

  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (!arg.startsWith('-')) {
      services.push(
        ...arg
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      )
      continue
    }
    if (arg === '--tail' || arg === '--lines') {
      const value = args[++index]
      if (!value) throw new Error(`${arg} needs a number`)
      options.set('tail', value)
      continue
    }
    if (arg.startsWith('--tail=') || arg.startsWith('--lines=')) {
      options.set('tail', arg.slice(arg.indexOf('=') + 1))
      continue
    }
    if (!SERVICE_FLAGS.has(arg)) throw new Error(`unknown option: ${arg}`)
    flags.add(arg)
  }

  const names: ServiceName[] = []
  for (const value of services) {
    if (value === 'default' || value === 'all') {
      names.push(...defaultServices())
      continue
    }
    if (!isServiceName(value)) {
      throw new Error(`unknown target: ${value} (expected hub, engine, lab, web, or default)`)
    }
    names.push(value)
  }

  return {
    services: resolveServices(names),
    explicit: names.length > 0,
    flags,
    options,
  }
}

export async function runStart(args: readonly string[]): Promise<number> {
  const parsed = parse(args)
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'start')
  if (guard) {
    console.error(guard)
    return 1
  }
  const ports = resolvePorts()
  const services = parsed.explicit ? parsed.services : defaultServices()

  let running = liveState(paths)
  if (running?.supervisor.state === 'stopping') {
    console.log(dim('The previous stack is still stopping…'))
    await waitForStackStop(paths)
    running = liveState(paths)
  }
  if (running) {
    if (parsed.flags.has('--foreground')) {
      console.error(
        warn('The Clara stack is already running. Stop it before starting in the foreground.')
      )
      return 1
    }
    // A live supervisor owns the service set, so add or start the requested
    // services through it instead of replacing the whole stack.
    const label = parsed.explicit ? services.join(', ') : 'the full stack'
    const spinner = startSpinner(`Starting ${label}`)
    try {
      const result = await controlServices(paths, 'start', services)
      if (!result.services.every((item) => item.error === undefined)) {
        spinner.fail('Some services did not start.')
        printControlDetails(paths, result)
        return 1
      }
      spinner.succeed('Clara is running')
      printControlDetails(paths, result)
      const report = await statusStack(paths, ports, services)
      printSummary(report.services)
      if (parsed.flags.has('--open')) openUrl(panelUrl(report))
      return 0
    } catch (cause) {
      spinner.fail('The Clara stack did not start.')
      throw cause
    }
  }

  const foreground = parsed.flags.has('--foreground')
  const spinner = foreground ? undefined : startSpinner(`Starting ${services.join(', ')}`)
  try {
    const code = await startStack({
      paths,
      ports,
      services,
      foreground,
      ...(spinner ? { onProgress: (message: string) => spinner.update(message) } : {}),
    })
    if (code !== 0) {
      spinner?.fail('The Clara stack did not start.')
      console.error(red('The Clara stack did not start.'))
      for (const name of services) {
        const tail = logTail(paths, name, 15)
        if (tail) console.error(dim(`--- ${name} ---\n${tail}`))
      }
      return code
    }
    spinner?.succeed('Clara is running')

    const report = await statusStack(paths, ports, services)
    printSummary(report.services)
    if (parsed.flags.has('--open')) openUrl(panelUrl(report))
    return 0
  } catch (cause) {
    spinner?.fail('The Clara stack did not start.')
    throw cause
  }
}

export async function runStop(args: readonly string[]): Promise<number> {
  const parsed = parse(args)
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'stop')
  if (guard) {
    console.error(guard)
    return 1
  }

  if (parsed.explicit) {
    let running = liveState(paths)
    if (running?.supervisor.state === 'stopping') {
      console.log(dim('The previous stack is still stopping…'))
      await waitForStackStop(paths)
      running = liveState(paths)
    }
    if (!running) {
      if (readServicesState(paths.stateFile)) {
        console.log(
          warn('The Clara stack is not running; leftovers will be cleaned on the next start.')
        )
      } else {
        console.log(dim('The Clara stack is not running.'))
      }
      return 0
    }

    const label = parsed.services.join(', ')
    const spinner = startSpinner(`Stopping ${label}`)
    try {
      const result = await controlServices(paths, 'stop', parsed.services)
      if (!result.services.every((item) => item.error === undefined)) {
        spinner.fail('Some services did not stop.')
        printControlDetails(paths, result)
        return 1
      }
      spinner.succeed(
        parsed.services.length === 1 ? `Stopped ${label}.` : 'Stopped the selected services.'
      )
      printControlDetails(paths, result)
      return 0
    } catch (cause) {
      spinner.fail('The Clara stack did not stop.')
      throw cause
    }
  }

  const spinner = startSpinner('Stopping the Clara stack')
  try {
    const result = await stopStack(paths, {
      onProgress: (message) => spinner.update(message),
    })
    if (result.code === 0) {
      spinner.succeed('Stopped the Clara stack.')
      if (result.cleaned.length > 0) {
        console.log(dim(`Cleaned up ${result.cleaned.join(', ')} after the supervisor exited.`))
      }
      return 0
    }
    spinner.fail(`Could not stop ${result.survivors.join(', ')}.`)
    console.error(warn(`Still running: ${result.survivors.join(', ')}.`))
    console.error(dim('The state is kept so `clara stop` can try again.'))
    return result.code
  } catch (cause) {
    spinner.fail('The Clara stack did not stop.')
    throw cause
  }
}

export async function runRestart(args: readonly string[]): Promise<number> {
  const parsed = parse(args)
  const paths = resolvePaths()
  const guard = stackGuard(detectRole(paths), 'restart')
  if (guard) {
    console.error(guard)
    return 1
  }
  const ports = resolvePorts()

  if (parsed.explicit) {
    let running = liveState(paths)
    if (running?.supervisor.state === 'stopping') {
      console.log(dim('The previous stack is still stopping…'))
      await waitForStackStop(paths)
      running = liveState(paths)
    }
    const label = parsed.services.join(', ')

    if (running) {
      const spinner = startSpinner(`Restarting ${label}`)
      try {
        const result = await controlServices(paths, 'restart', parsed.services)
        if (!result.services.every((item) => item.error === undefined)) {
          spinner.fail('Some services did not restart.')
          printControlDetails(paths, result)
          return 1
        }
        spinner.succeed(`Restarted ${label}.`)
        printControlDetails(paths, result)
      } catch (cause) {
        spinner.fail('The Clara stack did not restart.')
        throw cause
      }
    } else {
      const code = await startStack({
        paths,
        ports,
        services: parsed.services,
        foreground: false,
      })
      if (code !== 0) {
        console.error(red('The Clara stack did not restart.'))
        for (const name of parsed.services) {
          const tail = logTail(paths, name, 15)
          if (tail) console.error(dim(`--- ${name} ---\n${tail}`))
        }
        return code
      }
    }

    const report = await statusStack(paths, ports, parsed.services)
    printSummary(report.services)
    if (parsed.flags.has('--open')) openUrl(panelUrl(report))
    return 0
  }

  const code = await restartStack(paths, ports)
  if (code !== 0) {
    console.error(red('The Clara stack did not restart.'))
    return code
  }
  const supervised = readServicesState(paths.stateFile)?.supervisor.services ?? defaultServices()
  const report = await statusStack(paths, ports, supervised)
  printSummary(report.services)
  if (parsed.flags.has('--open')) openUrl(panelUrl(report))
  return 0
}

export async function runStatus(args: readonly string[]): Promise<number> {
  const parsed = parse(args)
  const paths = resolvePaths()
  const ports = resolvePorts()
  const role = detectRole(paths)
  const adapters = adapterListReport(paths)
  const pairedAdapters = readPairedAdapters(paths.dataDir)
  const hubs = adapterHubLinks(adapters)
  const engineRunners = await engineRunnerReport()

  if (role === 'adapter') {
    const local = localDeviceStatus(engineRunners.reachable, false)
    if (parsed.flags.has('--json')) {
      console.log(
        JSON.stringify(
          {
            version: version(),
            role,
            supervisorPid: null,
            services: [],
            hubs,
            adapters,
            pairedAdapters,
            engineRunners,
            ...statusDeviceJson(engineRunners, pairedAdapters, local, paths, process.env),
          },
          null,
          2
        )
      )
      return 0
    }
    printRemoteStatus(hubs, adapters, pairedAdapters, engineRunners, local)
    if (parsed.flags.has('--open')) {
      const web = hubs.find((hub) => hub.endpoints.web && !isLoopbackUrl(hub.endpoints.web))
        ?.endpoints.web
      if (web) openUrl(web)
      else console.log(warn('No adapter has reported a reachable hub web endpoint yet.'))
    }
    return 0
  }

  const services = parsed.explicit ? parsed.services : defaultServices()
  const report = await statusStack(paths, ports, services)
  const local = localDeviceStatus(engineRunners.reachable, readHubRunnerControl(paths).enabled)

  if (parsed.flags.has('--json')) {
    console.log(
      JSON.stringify(
        {
          ...report,
          role,
          hubs,
          adapters,
          pairedAdapters,
          engineRunners,
          ...statusDeviceJson(engineRunners, pairedAdapters, local, paths, process.env),
        },
        null,
        2
      )
    )
    return 0
  }

  await printStatus(paths, ports, services, true, report, role)
  printStatusExtras(adapters, pairedAdapters, engineRunners, local)
  if (parsed.flags.has('--open')) openUrl(panelUrl(report))
  return 0
}

export async function runLogs(args: readonly string[]): Promise<number> {
  const parsed = parse(args)
  const paths = resolvePaths()
  const guard = logsGuard(detectRole(paths))
  if (guard) {
    console.error(guard)
    return 1
  }
  const services = parsed.explicit ? parsed.services : defaultServices()
  const tail = Number.parseInt(parsed.options.get('tail') ?? '80', 10)
  return followLogs({
    paths,
    services,
    lines: Number.isInteger(tail) && tail > 0 ? tail : 80,
    follow: !parsed.flags.has('--no-follow'),
  })
}

async function printStatus(
  paths: ReturnType<typeof resolvePaths>,
  ports: Ports,
  services: readonly ServiceName[],
  header: boolean,
  known?: StatusReport,
  role: ClaraRole = 'hub'
): Promise<void> {
  const list = known?.services ?? (await statusStack(paths, ports, services)).services
  if (header) {
    const uptime = Math.max(0, ...list.map((service) => service.uptimeMs ?? 0))
    const suffix = uptime > 0 ? ` · up ${formatDuration(uptime)}` : ''
    console.log(bold(`Clara ${version()} · ${role === 'hub' ? 'hub host' : 'local'}${suffix}`))
    console.log('')
  }
  const expected = { version: known?.version ?? version(), protocol: PROTOCOL_VERSION }
  console.log(renderTable(list, statusColumns(expected)))
  const notes = [endpointNote(list), versionNote(list, expected.version)].filter(
    (note): note is string => note !== undefined
  )
  if (notes.length > 0) {
    console.log('')
    for (const note of notes) console.log(`  ${note}`)
  }
}

function printRemoteStatus(
  hubs: readonly AdapterHubLink[],
  adapters: readonly ReturnType<typeof adapterListReport>[number][],
  pairedAdapters: readonly PairedAdapterStatus[],
  engineRunners: EngineRunnerReport,
  local: LocalDeviceStatus
): void {
  console.log(bold(`Clara ${version()} · ${roleLabel('adapter')}`))
  console.log('')
  console.log(dim('This machine runs adapters. The Clara services run on the hub host.'))
  if (hubs.length === 0) {
    console.log('')
    console.log(warn('No adapter has reported a hub connection yet.'))
    console.log(dim('Start one with `clara adapter start <kind>`.'))
  }

  for (const hub of hubs) {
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
  printStatusExtras(adapters, pairedAdapters, engineRunners, local)
}

function localDeviceStatus(engineReachable: boolean, hubEnabled: boolean): LocalDeviceStatus {
  const managed = readManagedRunner(process.env)
  return {
    host: osHostname(),
    ...(managed && isAlive(managed.pid)
      ? {
          managed: {
            pid: managed.pid,
            startedAt: managed.startedAt,
            workspaces: managed.workspaces,
          },
        }
      : {}),
    consumers: liveConsumers(process.env),
    hubEnabled,
    engineReachable,
  }
}

function linkState(hub: AdapterHubLink): string {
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

function printControlDetails(paths: ReturnType<typeof resolvePaths>, result: ControlResult): void {
  for (const item of result.services) {
    if (item.error !== undefined) {
      console.error(red(`${item.name}: ${item.error}`))
      const tail = logTail(paths, item.name, 15)
      if (tail) console.error(dim(`--- ${item.name} ---\n${tail}`))
      continue
    }
    if (result.action === 'stop') {
      console.log(dim(item.already ? `${item.name} was already stopped.` : `Stopped ${item.name}.`))
    } else if (result.action === 'start' && item.already) {
      console.log(dim(`${item.name} was already running.`))
    } else if (result.action === 'restart') {
      console.log(dim(`Restarted ${item.name}.`))
    }
  }
}

function printSummary(services: readonly ServiceStatus[]): void {
  const hub = services.find((service) => service.name === 'hub')
  const web = services.find((service) => service.name === 'web')
  const engine = services.find((service) => service.name === 'engine')
  const lab = services.find((service) => service.name === 'lab')
  console.log('')
  console.log(success(`Clara ${version()} is running`))
  console.log('')
  if (hub) console.log(`  panel   ${cyan(hub.url)}`)
  if (web) console.log(`  web     ${cyan(web.url)}`)
  if (engine) console.log(`  engine  ${cyan(engine.url)}`)
  if (lab) console.log(`  lab     ${cyan(lab.url)}`)
  console.log('')
  console.log(dim('  logs   clara logs -f'))
  console.log(dim('  pair   clara pair hub'))
  console.log(dim('  stop   clara stop'))
}

function panelUrl(report: { services: ServiceStatus[] }): string {
  const hub = report.services.find((service) => service.name === 'hub')
  return hub ? `${hub.url}/` : `http://127.0.0.1:${SPECS.hub.port(resolvePorts())}/`
}
