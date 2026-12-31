import { describe, expect, it } from 'vitest'
import { commands, renderHelp } from '../src/cli.ts'

describe('command help', () => {
  it('lists every public command grouped into core and subsystems', () => {
    const help = renderHelp()
    for (const command of commands) expect(help).toContain(command.name)
    expect(help).toContain('Core hub-server:')
    expect(help).toContain('Subsystems:')
    expect(help).toContain('--color <auto|always|never>')
    expect(help).not.toContain('--no-color')
    expect(help).not.toContain('Examples:')
  })

  it('does not expose removed top-level commands or aliases', () => {
    const help = renderHelp()
    for (const removed of [
      'clara ps',
      'clara logs',
      'clara install ',
      'clara adapter ',
      'clara runner ',
      'clara routing',
      'clara desktop',
      'clara tui',
      'clara service ',
      'clara pair ',
      '  pair ',
    ]) {
      expect(help).not.toContain(removed)
    }
    expect(commands.some((command) => command.name === 'pair')).toBe(false)
    expect(renderHelp('pair')).toContain('unknown command: pair')
  })

  it('renders usage and options for core commands', () => {
    const help = renderHelp('start')
    expect(help).toContain('Start the desired local composition')
    expect(help).toContain('clara start [--foreground]')
    expect(help).toContain('--foreground')

    const status = renderHelp('status')
    expect(status).toContain('clara status [--json]')
    expect(status).not.toContain('--open')

    const log = renderHelp('log')
    expect(log).toContain('clara log [--tail <n>] [--no-follow]')
    const update = renderHelp('update')
    expect(update).toContain('clara update [--check] [--registry <id>] [--json]')
    expect(update).toContain('--check')
    expect(update).toContain('--registry <id>')
    expect(update).toContain('--json')
    expect(update).not.toContain('--file')

    const upgrade = renderHelp('upgrade')
    expect(upgrade).toContain(
      'clara upgrade [--registry <id>] [--no-restart] [--force] [--allow-downgrade] [--yes] [--json] | --rollback | --file <archive> --version <v>'
    )
    expect(upgrade).toContain('--registry <id>')
    expect(upgrade).toContain('--no-restart')
    expect(upgrade).toContain('--force')
    expect(upgrade).toContain('--allow-downgrade')
    expect(upgrade).toContain('--yes')
    expect(upgrade).toContain('--rollback')
    expect(upgrade).toContain('--file <archive>')
    expect(upgrade).toContain('--version <v>')
    expect(upgrade).toContain('--json')
  })

  it('renders usage and options for subsystem routes', () => {
    expect(renderHelp('services')).toContain('clara services panel --open')
    expect(renderHelp('services')).toContain('clara services engine routing')
    const engine = renderHelp('services', ['engine'])
    expect(engine).toContain('clara services engine status')
    expect(engine).not.toContain('--open')
    const panel = renderHelp('services', ['panel'])
    expect(panel).toContain('clara services panel --open')
    expect(renderHelp('services', ['engine', 'routing'])).toContain(
      'clara services engine routing show'
    )
    expect(renderHelp('clients')).toContain('clara clients status [--json]')
    expect(renderHelp('clients')).toContain(
      'clara clients pair [--no-relay] [--no-qr] [--cancel <pairing-id>] [--json]'
    )
    expect(renderHelp('setup')).toContain('--token <token>')
    expect(renderHelp('devices')).toContain('clara devices status [--json]')
    expect(renderHelp('devices')).toContain('clara devices list [--json]')
    expect(renderHelp('devices')).toContain('clara devices alias <id> [<name> | --clear] [--json]')
    expect(renderHelp('devices')).toContain('clara devices revoke --all [--json]')
    expect(renderHelp('devices')).toContain('clara devices purge <id> [--json]')
    expect(renderHelp('adapters')).toContain(
      'clara adapters upgrade [kind] [--registry <id>] [--no-start] [--allow-downgrade] [--yes] [--json]'
    )
    expect(renderHelp('adapters')).toContain(
      'clara adapters <kind> start|stop|restart|status|log|verify|upgrade'
    )
    expect(renderHelp('adapters')).toContain(
      'clara adapters pair <kind> [--harness <kind>] [--transport local|relay|docker] [--ws-url <url>] [--install] [--json]'
    )
    expect(renderHelp('adapters')).toContain('clara adapters pair --cancel <pairing-id> [--json]')
    expect(renderHelp('adapters')).not.toContain('clara pair adapter')
    expect(renderHelp('adapters', ['opencode'])).toContain(
      'clara adapters opencode upgrade [--registry <id>] [--no-start] [--allow-downgrade] [--yes] [--json]'
    )
    expect(renderHelp('interfaces')).toContain('clara interfaces desktop')
    expect(renderHelp('interfaces')).toContain('clara interfaces tui')
    expect(renderHelp('interfaces')).toContain(
      'clara interfaces desktop install|upgrade|status|uninstall'
    )
    expect(renderHelp('interfaces')).toContain(
      'clara interfaces tui install|upgrade|status|uninstall'
    )
    expect(renderHelp('interfaces', ['desktop'])).toContain(
      'clara interfaces desktop upgrade [--registry <id>] [--base-url <url>] [--bin-dir <dir>] [--allow-downgrade] [--yes] [--json]'
    )
    expect(renderHelp('interfaces', ['tui'])).toContain(
      'clara interfaces tui upgrade [--registry <id>] [--base-url <url>] [--bin-dir <dir>] [--allow-downgrade] [--yes] [--json]'
    )
    expect(renderHelp('runners')).toContain('clara runners log')
    expect(renderHelp('registry', ['install'])).toContain('clara registry install')
  })

  it('reports an unknown command without throwing', () => {
    expect(renderHelp('nope')).toContain('unknown command: nope')
  })

  it('does not list hidden dispatch commands', () => {
    const help = renderHelp()
    expect(help).not.toContain('__serve')
    expect(help).not.toContain('__supervise')
    expect(help).not.toContain('__hub')
  })
})
