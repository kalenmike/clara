import { describe, expect, it } from 'vitest'
import type { ClaraHarnessConnection, ClaraModel, ClaraModelFavorite } from '@clara/api-contract'
import {
  modelFavoriteFor,
  modelFavoriteKeys,
  modelOptionsForKind,
  normalizeModelFavorites,
  resolveModelFavorites,
  withModelFavorite,
} from '@/features/models/model-favorites'

function harness(overrides: Partial<ClaraHarnessConnection> = {}): ClaraHarnessConnection {
  return {
    harnessID: 'harness-opencode-a',
    kind: 'opencode',
    label: 'OpenCode on laptop',
    online: true,
    capabilities: {},
    ...overrides,
  }
}

function model(overrides: Partial<ClaraModel> = {}): ClaraModel {
  return {
    id: 'anthropic/claude-sonnet-4-5',
    modelID: 'claude-sonnet-4-5',
    providerID: 'anthropic',
    name: 'Claude Sonnet 4.5',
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

const sonnet: ClaraModelFavorite = {
  harnessKind: 'opencode',
  providerID: 'anthropic',
  modelID: 'claude-sonnet-4-5',
}

describe('model favorite identity', () => {
  it('uses the machine IDs, not display names or adapter identity', () => {
    expect(
      modelFavoriteFor(
        harness({ harnessID: 'a', label: 'Laptop' }),
        model({ name: 'Display name' })
      )
    ).toEqual(sonnet)
    expect(
      modelFavoriteFor(harness({ harnessID: 'b', label: 'Desktop' }), model({ name: 'Another' }))
    ).toEqual(sonnet)
  })

  it('normalizes and deduplicates identical triples while keeping harness kinds distinct', () => {
    const claude = { ...sonnet, harnessKind: 'claude' }
    expect(
      normalizeModelFavorites([
        { ...sonnet, harnessKind: ' opencode ', modelID: ' claude-sonnet-4-5 ' },
        sonnet,
        claude,
        { harnessKind: ' ', providerID: 'anthropic', modelID: 'x' },
      ])
    ).toEqual([sonnet, claude])
    expect(modelFavoriteKeys([sonnet, sonnet, claude]).size).toBe(2)
  })

  it('applies optimistic adds and removes to one triple only', () => {
    const claude = { ...sonnet, harnessKind: 'claude' }
    const added = withModelFavorite({ favorites: [claude] }, sonnet, true)
    expect(added.favorites).toEqual([claude, sonnet])
    expect(withModelFavorite(added, sonnet, true).favorites).toEqual([claude, sonnet])
    expect(withModelFavorite(added, sonnet, false).favorites).toEqual([claude])
  })
})

describe('resolveModelFavorites', () => {
  const a = harness({ harnessID: 'opencode-a', label: 'Laptop' })
  const b = harness({ harnessID: 'opencode-b', label: 'Desktop' })
  const claude = harness({ harnessID: 'claude-a', kind: 'claude', label: 'Claude Code' })

  it('keeps each favorite once when several ready connections expose it', () => {
    const modelOnA = model({ name: 'Sonnet on laptop' })
    const modelOnB = model({ name: 'Sonnet on desktop' })
    const options = [
      { harness: a, model: modelOnA },
      { harness: b, model: modelOnB },
    ]

    const resolved = resolveModelFavorites({
      favorites: [sonnet, sonnet],
      options,
      currentHarnessID: 'opencode-b',
    })

    expect(resolved).toHaveLength(1)
    expect(resolved[0]?.option.harness.harnessID).toBe('opencode-b')
    expect(resolved[0]?.copies.map((copy) => copy.harness.harnessID)).toEqual([
      'opencode-a',
      'opencode-b',
    ])
  })

  it('resolves deterministically and omits favorites with no usable copy', () => {
    const options = [{ harness: a, model: model() }]
    const missing = { ...sonnet, providerID: 'openai', modelID: 'gpt-5' }
    const claudeFavorite = { ...sonnet, harnessKind: 'claude' }

    const resolved = resolveModelFavorites({
      favorites: [claudeFavorite, missing, sonnet],
      options,
    })

    expect(resolved.map((entry) => entry.favorite)).toEqual([sonnet])
    expect(resolved[0]?.option.harness.harnessID).toBe('opencode-a')
  })

  it('respects a locked harness by only resolving its own list of options', () => {
    const lockedOptions = [{ harness: claude, model: model() }]
    expect(resolveModelFavorites({ favorites: [sonnet], options: lockedOptions })).toEqual([])
    expect(
      resolveModelFavorites({
        favorites: [{ ...sonnet, harnessKind: 'claude' }],
        options: lockedOptions,
        currentHarnessID: 'claude-a',
      }).map((entry) => entry.option.harness.harnessID)
    ).toEqual(['claude-a'])
  })

  it('filters regular options by the selected harness kind', () => {
    const options = [
      { harness: a, model: model() },
      { harness: claude, model: model() },
    ]
    expect(modelOptionsForKind(options, 'claude')).toEqual([{ harness: claude, model: model() }])
    expect(modelOptionsForKind(options, undefined)).toEqual(options)
  })
})
