import { describe, expect, it } from 'vitest'
import type { ClaraHarnessConnection, ClaraModel, ClaraProjectLocation } from '@clara/api-contract'
import {
  buildHarnessModelOptions,
  defaultHarnessKind,
  harnessConnectionsForLocations,
  harnessKindOptions,
  harnessModelSearchValue,
  harnessOptionSummary,
  modelDisplayName,
} from './harness-models'
import type { HiddenModelsState } from './visibility'

function location(overrides: Partial<ClaraProjectLocation>): ClaraProjectLocation {
  return {
    id: 'location',
    projectID: 'project',
    harnessID: 'harness-a',
    harnessKind: 'opencode',
    harnessLabel: 'OpenCode',
    online: true,
    directory: '/work/shared',
    canonical: '/work/shared',
    harnessProjectIDs: ['project'],
    linked: true,
    ...overrides,
  }
}

function harness(overrides: Partial<ClaraHarnessConnection>): ClaraHarnessConnection {
  return {
    harnessID: 'harness-a',
    kind: 'opencode',
    label: 'OpenCode',
    online: true,
    capabilities: {},
    ...overrides,
  }
}

function model(overrides: Partial<ClaraModel>): ClaraModel {
  return {
    id: 'model',
    modelID: 'model',
    providerID: 'provider',
    name: 'Model',
    capabilities: { tools: true, input: ['text'], output: ['text'] },
    variants: [],
    time: { released: 0 },
    cost: [],
    status: 'active',
    enabled: true,
    limit: { context: 1000, output: 1000 },
    ...overrides,
  }
}

const hidden: HiddenModelsState = {
  version: 2,
  harnesses: {
    'harness-b': { providers: [], models: ['provider/hidden'] },
  },
}

describe('buildHarnessModelOptions', () => {
  it('collects visible models from every harness and respects each visibility group', () => {
    const catalogs = new Map([
      [
        'harness-a',
        {
          data: [model({ modelID: 'a1' }), model({ modelID: 'off', enabled: false })],
          isPending: false,
          isError: false,
        },
      ],
      [
        'harness-b',
        {
          data: [model({ modelID: 'b1' }), model({ modelID: 'hidden' })],
          isPending: false,
          isError: false,
        },
      ],
    ])

    const options = buildHarnessModelOptions({
      harnesses: [
        harness({ harnessID: 'harness-a' }),
        harness({ harnessID: 'harness-b', kind: 'claude', label: 'Claude Code' }),
      ],
      catalogs,
      hidden,
    })

    expect(options.map((option) => `${option.harness.harnessID}/${option.model.modelID}`)).toEqual([
      'harness-a/a1',
      'harness-b/b1',
    ])
  })

  it('filters by harness kind and keeps duplicate provider/model rows per adapter', () => {
    const catalogs = new Map([
      [
        'a',
        {
          data: [model({ modelID: 'same' })],
          isPending: false,
          isError: false,
        },
      ],
      [
        'b',
        {
          data: [model({ modelID: 'same' })],
          isPending: false,
          isError: false,
        },
      ],
    ])
    const harnesses = [
      harness({ harnessID: 'a', kind: 'opencode' }),
      harness({ harnessID: 'b', kind: 'opencode' }),
    ]

    expect(buildHarnessModelOptions({ harnesses, catalogs, hidden, kind: 'claude' })).toHaveLength(
      0
    )
    expect(
      buildHarnessModelOptions({ harnesses, catalogs, hidden, kind: 'opencode' })
    ).toHaveLength(2)
  })
})

describe('harnessKindOptions', () => {
  it('lists only the kinds that are set up, in the shipped order', () => {
    const options = harnessKindOptions([
      harness({ harnessID: 'c', kind: 'claude' }),
      harness({ harnessID: 'o', kind: 'opencode' }),
    ])
    expect(options.map((option) => option.kind)).toEqual(['opencode', 'claude'])
  })

  it('tells an offline adapter from a harness that does not answer', () => {
    const options = harnessKindOptions([
      harness({ harnessID: 'o', kind: 'opencode', online: false }),
      harness({ harnessID: 'c', kind: 'claude', harnessReachable: false }),
    ])
    expect(options.map((option) => option.status)).toEqual(['offline', 'unreachable'])
    expect(options.map(harnessOptionSummary)).toEqual([
      'OpenCode is offline',
      'Claude Code isn’t responding',
    ])
  })

  it('stays ready while one of several adapters is', () => {
    const [option] = harnessKindOptions([
      harness({ harnessID: 'a', online: false }),
      harness({ harnessID: 'b' }),
    ])
    expect(option).toMatchObject({ status: 'ready', ready: 1 })
    expect(harnessOptionSummary(option!)).toBe('OpenCode · 1 of 2 online')
  })
})

describe('defaultHarnessKind', () => {
  const opencode = harness({ harnessID: 'o' })
  const claude = harness({ harnessID: 'c', kind: 'claude' })
  const pi = harness({ harnessID: 'p', kind: 'pi' })
  const pick = (list: ClaraHarnessConnection[], current?: string) =>
    defaultHarnessKind(harnessKindOptions(list), current)

  it('keeps the current harness while it is ready', () => {
    expect(pick([opencode, claude], 'claude')).toBe('claude')
  })

  it('falls back to the only ready harness, else to all of them', () => {
    const off = { ...claude, online: false }
    expect(pick([opencode, off], 'claude')).toBe('opencode')
    expect(pick([opencode, off, pi], 'claude')).toBeUndefined()
    expect(pick([opencode, claude])).toBeUndefined()
  })
})

describe('harnessModelSearchValue', () => {
  it('includes the adapter label, kind, and host', () => {
    const value = harnessModelSearchValue({
      harness: harness({
        harnessID: 'a',
        kind: 'claude',
        label: 'Claude Code',
        host: { hostname: 'build-box' },
      }),
      model: model({ name: 'Sonnet', providerID: 'anthropic', modelID: 'sonnet' }),
    })

    expect(value).toContain('Sonnet')
    expect(value).toContain('anthropic')
    expect(value).toContain('claude')
    expect(value).toContain('build-box')
  })
})

describe('modelDisplayName', () => {
  const models = [
    model({ id: 'openai/gpt-5', modelID: 'gpt-5', providerID: 'openai', name: 'GPT-5' }),
  ]

  it('returns the catalog name for the provider and model id', () => {
    expect(modelDisplayName(models, { id: 'gpt-5', providerID: 'openai' })).toBe('GPT-5')
  })

  it('resolves the catalog name for a canonical model id', () => {
    const catalog = [
      model({
        id: 'anthropic/sonnet',
        modelID: 'sonnet',
        canonical: 'claude-sonnet-4-5',
        providerID: 'anthropic',
        name: 'Claude Sonnet',
      }),
    ]

    expect(
      modelDisplayName(catalog, { id: 'claude-sonnet-4-5-20250929', providerID: 'anthropic' })
    ).toBe('Claude Sonnet')
  })

  it('falls back to the model id when the catalog is missing or has no match', () => {
    expect(modelDisplayName(undefined, { id: 'gpt-5', providerID: 'openai' })).toBe('gpt-5')
    expect(modelDisplayName(models, { id: 'missing', providerID: 'openai' })).toBe('missing')
    expect(modelDisplayName(models, { id: 'gpt-5', providerID: 'other' })).toBe('gpt-5')
  })
})

describe('harnessConnectionsForLocations', () => {
  it('reuses paired connections and synthesizes missing ones per workspace', () => {
    const paired = harness({ harnessID: 'harness-a', label: 'OpenCode' })
    const connections = harnessConnectionsForLocations(
      [
        location({ id: 'a', harnessID: 'harness-a' }),
        location({
          id: 'b',
          harnessID: 'harness-b',
          harnessKind: 'claude',
          harnessLabel: 'Claude Code',
          online: false,
          harnessHost: { hostname: 'build-box' },
        }),
      ],
      [paired]
    )

    expect(connections).toHaveLength(2)
    expect(connections[0]).toBe(paired)
    expect(connections[1]).toMatchObject({
      harnessID: 'harness-b',
      kind: 'claude',
      online: false,
      host: { hostname: 'build-box' },
    })
  })
})
