import { describe, expect, it } from 'vitest'
import type { ClaraModel } from '@clara/api-contract'
import { resolveCatalogModel } from './model-resolution'

function model(overrides: Partial<ClaraModel> = {}): ClaraModel {
  return {
    id: 'anthropic/claude-sonnet-4-5',
    modelID: 'sonnet',
    providerID: 'anthropic',
    canonical: 'claude-sonnet-4-5',
    name: 'Claude Sonnet',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 200_000, output: 64_000 },
    ...overrides,
  }
}

describe('resolveCatalogModel', () => {
  it('resolves a canonical reference to an alias catalog row', () => {
    const alias = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })

    expect(resolveCatalogModel([alias], { id: 'claude-sonnet-4-5', providerID: 'anthropic' })).toBe(
      alias
    )
  })

  it('prefers an exact model id match over another row canonical match', () => {
    const alias = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })
    const exact = model({
      id: 'anthropic/claude-sonnet-4-5',
      modelID: 'claude-sonnet-4-5',
      canonical: 'claude-sonnet-4-5-20250929',
    })

    expect(
      resolveCatalogModel([alias, exact], { id: 'claude-sonnet-4-5', providerID: 'anthropic' })
    ).toBe(exact)
  })

  it('requires the provider to match', () => {
    const alias = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })

    expect(
      resolveCatalogModel([alias], { id: 'claude-sonnet-4-5', providerID: 'openai' })
    ).toBeUndefined()
  })
})

describe('resolveCatalogModel normalization', () => {
  it('normalizes context markers and snapshot suffixes', () => {
    const base = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })

    expect(
      resolveCatalogModel([base], { id: 'claude-sonnet-4-5[1m]', providerID: 'anthropic' })
    ).toBe(base)
    expect(
      resolveCatalogModel([base], {
        id: 'claude-sonnet-4-5-20250929',
        providerID: 'anthropic',
      })
    ).toBe(base)
    expect(
      resolveCatalogModel([base], {
        id: 'claude-sonnet-4-5-20250929[1m]',
        providerID: 'anthropic',
      })
    ).toBe(base)

    const snapshot = model({
      modelID: 'sonnet-snapshot',
      canonical: 'claude-sonnet-4-5-20250929',
    })
    expect(
      resolveCatalogModel([snapshot], { id: 'claude-sonnet-4-5', providerID: 'anthropic' })
    ).toBe(snapshot)
  })

  it('prefers the most specific normalized row', () => {
    const base = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })
    const snapshot = model({
      id: 'anthropic/claude-sonnet-4-5-20250929',
      modelID: 'sonnet-20250929',
      canonical: 'claude-sonnet-4-5-20250929',
    })

    expect(
      resolveCatalogModel([base, snapshot], {
        id: 'claude-sonnet-4-5-20250929[1m]',
        providerID: 'anthropic',
      })
    ).toBe(snapshot)
  })

  it('does not resolve different model families or unrelated snapshots', () => {
    const sonnet = model({ modelID: 'sonnet', canonical: 'claude-sonnet-4-5' })
    const opus = model({
      id: 'anthropic/claude-opus-4-5',
      modelID: 'opus',
      canonical: 'claude-opus-4-5',
    })

    expect(
      resolveCatalogModel([sonnet, opus], { id: 'claude-opus-4-5', providerID: 'anthropic' })
    ).toBe(opus)
    expect(
      resolveCatalogModel([sonnet], { id: 'claude-haiku-4-5', providerID: 'anthropic' })
    ).toBeUndefined()
    expect(
      resolveCatalogModel([sonnet], { id: 'claude-sonnet-4', providerID: 'anthropic' })
    ).toBeUndefined()
    expect(
      resolveCatalogModel([model({ canonical: 'claude-sonnet-4-5-20250929' })], {
        id: 'claude-sonnet-4-5-20251001',
        providerID: 'anthropic',
      })
    ).toBeUndefined()
  })
})
