import { describe, expect, it } from 'vitest'
import { parseInstallSpec } from '../src/commands/install.ts'
import type { Flags } from '../src/commands/flags.ts'

function flags(options: Record<string, string> = {}, list: string[] = []): Flags {
  return {
    flags: new Set(list),
    options: new Map(Object.entries(options)),
    positionals: [],
  }
}

describe('install target parser', () => {
  it('parses a bare product and an optional version', () => {
    expect(parseInstallSpec('opencode', flags())).toEqual({ product: 'opencode' })
    expect(parseInstallSpec('opencode@1.2.3', flags())).toEqual({
      product: 'opencode',
      version: '1.2.3',
    })
  })

  it('parses section/product and provider/product', () => {
    expect(parseInstallSpec('adapters/opencode', flags())).toEqual({
      section: 'adapters',
      product: 'opencode',
    })
    expect(parseInstallSpec('clara/opencode', flags())).toEqual({
      provider: 'clara',
      product: 'opencode',
    })
  })

  it('parses provider/section/product and registry/provider/section/product', () => {
    expect(parseInstallSpec('clara/adapters/opencode', flags())).toEqual({
      provider: 'clara',
      section: 'adapters',
      product: 'opencode',
    })
    expect(parseInstallSpec('official/clara/adapters/opencode@2.0.0', flags())).toEqual({
      registry: 'official',
      provider: 'clara',
      section: 'adapters',
      product: 'opencode',
      version: '2.0.0',
    })
  })

  it('lets flags fill and override positional fields', () => {
    expect(
      parseInstallSpec(
        'opencode',
        flags({ registry: 'dev', section: 'adapters', version: '^2.0.0' })
      )
    ).toEqual({
      product: 'opencode',
      registry: 'dev',
      section: 'adapters',
      version: '^2.0.0',
    })
    expect(
      parseInstallSpec('official/clara/themes/night', flags({ registry: 'dev', provider: 'other' }))
    ).toEqual({
      product: 'night',
      registry: 'dev',
      provider: 'other',
      section: 'themes',
    })
  })

  it('rejects malformed targets and unknown sections', () => {
    expect(() => parseInstallSpec('a/b/c/d/e', flags())).toThrow(/invalid install target/)
    expect(() => parseInstallSpec('clara/nope/opencode', flags())).toThrow(/invalid install target/)
    expect(() => parseInstallSpec('opencode@', flags())).toThrow(/invalid install target/)
    expect(() => parseInstallSpec('opencode@1@2', flags())).toThrow(/invalid install target/)
    expect(() => parseInstallSpec('BAD/opencode', flags())).toThrow(/invalid/)
  })
})
