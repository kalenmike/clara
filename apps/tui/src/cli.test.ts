import { describe, expect, it } from 'vitest'
import { HELP, parseArgs } from './cli.ts'

describe('terminal arguments', () => {
  it('parses the version flags', () => {
    expect(parseArgs(['--version']).version).toBe(true)
    expect(parseArgs(['-v']).version).toBe(true)
    expect(parseArgs([]).version).toBe(false)
  })

  it('documents the version flag', () => {
    expect(HELP).toContain('--version, -v')
    expect(HELP).toContain('clara-tui [options]')
  })

  it('rejects an unknown argument', () => {
    expect(() => parseArgs(['--bogus'])).toThrow('Unknown argument: --bogus')
  })
})
