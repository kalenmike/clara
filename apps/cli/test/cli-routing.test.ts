import { afterEach, describe, expect, it, vi } from 'vitest'
import { runCli, renderHelp } from '../src/cli.ts'

const originalExitCode = process.exitCode

afterEach(() => {
  process.exitCode = originalExitCode
  vi.restoreAllMocks()
})

describe('canonical command routing', () => {
  it.each([
    'ps',
    'logs',
    'install',
    'adapter',
    'runner',
    'routing',
    'desktop',
    'tui',
    'service',
    'pair',
  ])('fails removed top-level command %s as unknown without a moved-to hint', async (name) => {
    const logs: string[] = []
    const errors: string[] = []
    vi.spyOn(console, 'log').mockImplementation((...parts) => {
      logs.push(parts.map(String).join(' '))
    })
    vi.spyOn(console, 'error').mockImplementation((...parts) => {
      errors.push(parts.map(String).join(' '))
    })
    process.exitCode = undefined
    await runCli([name])
    expect(process.exitCode).toBe(2)
    expect(errors.join('\n')).toContain(`unknown command: ${name}`)
    const output = `${errors.join('\n')}\n${logs.join('\n')}`
    expect(output).not.toMatch(/moved to|use `clara|legacy/i)
    expect(output).toContain('Core hub-server:')
    expect(output).toContain('Subsystems:')
  })

  it('renders nested route help for canonical routes', () => {
    expect(renderHelp('services', ['engine', 'routing'])).toContain(
      'clara services engine routing show'
    )
    expect(renderHelp('services', ['panel'])).toContain('clara services panel --open')
    expect(renderHelp('interfaces', ['tui'])).toContain('clara interfaces tui install')
    expect(renderHelp('registry', ['install'])).toContain('clara registry install')
  })

  it('does not expose old help examples', () => {
    const help = renderHelp()
    expect(help).not.toContain('clara ps')
    expect(help).not.toContain('clara logs')
    expect(help).not.toContain('clara engine routing')
  })
})
