import { describe, expect, it } from 'vitest'
import { commands, renderHelp } from '../src/cli.ts'

describe('command help', () => {
  it('lists every public command grouped into core and subsystems', () => {
    const help = renderHelp()
    for (const command of commands) expect(help).toContain(command.name)
    expect(help).toContain('Core hub-server:')
    expect(help).toContain('Subsystems:')
    expect(help).toContain('clara start')
    expect(help).toContain('clara status')
    expect(help).toContain('clara services panel --open')
    expect(help).toContain('clara adapters status')
    expect(help).toContain('clara runners status')
    expect(help).toContain('clara pair hub')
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
    ]) {
      expect(help).not.toContain(removed)
    }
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
    expect(update).toContain('--registry <id>')
    expect(update).toContain('--file <archive>')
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
    expect(renderHelp('devices')).toContain('clara devices status [--json]')
    expect(renderHelp('adapters')).toContain(
      'clara adapters <kind> start|stop|restart|status|log|verify'
    )
    expect(renderHelp('interfaces')).toContain('clara interfaces desktop')
    expect(renderHelp('interfaces')).toContain('clara interfaces tui')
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
  })
})
