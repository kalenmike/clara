import { describe, expect, it } from 'vitest'
import { modelList } from '../src/catalog.ts'
import {
  applyObservedModelLimits,
  extractObservedModelLimits,
  mergeObservedModelLimits,
  normalizeClaudeModelID,
  resolveModelLimit,
} from '../src/model-limits.ts'
import { ollamaModels } from '../src/ollama.ts'
import type { ClaudeCatalog } from '../src/sdk.ts'

const catalog: ClaudeCatalog = {
  provider: { id: 'anthropic', name: 'Anthropic' },
  models: [
    {
      value: 'sonnet',
      name: 'Claude Sonnet',
      description: 'Balanced',
      resolvedModel: 'claude-sonnet-4-6',
      family: 'sonnet',
      capabilities: {
        tools: true,
        input: ['text', 'image'],
        output: ['text'],
        temperature: false,
      },
      cost: [{ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }],
    },
    { value: 'haiku', name: 'Claude Haiku', description: 'Fast' },
  ],
  agents: [],
  commands: [],
  skills: [],
  plugins: [],
  tools: [],
  terminalCommands: [],
}

describe('Claude model limit extraction', () => {
  it('captures raw and canonical limits and ignores invalid values', () => {
    const limits = extractObservedModelLimits({
      'claude-sonnet-4-6-20260101': {
        contextWindow: 1_000_000,
        maxOutputTokens: 64_000,
        canonicalModel: 'claude-sonnet-4-6',
      },
      'sonnet[1m]': {
        contextWindow: 1_000_000,
        maxOutputTokens: 0,
        canonicalModel: 'claude-sonnet-4-6',
      },
      infinite: { contextWindow: Number.POSITIVE_INFINITY, maxOutputTokens: 1_024 },
      crashed: { contextWindow: 0, maxOutputTokens: -1, canonicalModel: 'claude-opus' },
    })

    expect(limits['claude-sonnet-4-6-20260101']).toEqual({
      context: 1_000_000,
      output: 64_000,
    })
    expect(limits['claude-sonnet-4-6']).toEqual({
      context: 1_000_000,
      output: 64_000,
    })
    expect(limits['sonnet[1m]']).toEqual({ context: 1_000_000 })
    expect(limits.infinite).toEqual({ output: 1_024 })
    expect(limits.crashed).toBeUndefined()
    expect(limits['claude-opus']).toBeUndefined()
  })

  it('merges observations and reports only real changes', () => {
    const observed = extractObservedModelLimits({
      sonnet: { contextWindow: 1_000_000, maxOutputTokens: 64_000 },
    })
    const first = mergeObservedModelLimits({}, observed)
    expect(first.changed).toBe(true)
    expect(first.limits).toEqual({ sonnet: { context: 1_000_000, output: 64_000 } })

    const repeated = mergeObservedModelLimits(first.limits, observed)
    expect(repeated.changed).toBe(false)

    const updated = mergeObservedModelLimits(
      first.limits,
      extractObservedModelLimits({ sonnet: { contextWindow: 500_000, maxOutputTokens: 64_000 } })
    )
    expect(updated.changed).toBe(true)
    expect(updated.limits.sonnet).toEqual({ context: 500_000, output: 64_000 })

    const invalid = mergeObservedModelLimits(first.limits, {
      sonnet: { context: 0, output: Number.NaN },
    })
    expect(invalid.changed).toBe(false)
  })
})

describe('Claude model limit application', () => {
  it('matches a row through its resolved/canonical model id', () => {
    const observed = extractObservedModelLimits({
      'claude-sonnet-4-6-20260101': {
        contextWindow: 500_000,
        maxOutputTokens: 32_000,
        canonicalModel: 'claude-sonnet-4-6',
      },
    })
    const models = applyObservedModelLimits(catalog.models, observed)
    expect(models[0]).toMatchObject({
      value: 'sonnet',
      resolvedModel: 'claude-sonnet-4-6',
      family: 'sonnet',
      capabilities: catalog.models[0]?.capabilities,
      cost: catalog.models[0]?.cost,
      limit: { context: 500_000, output: 32_000 },
    })
    expect(models[1]?.limit).toBeUndefined()
  })

  it('matches [1m]-normalized aliases in either direction', () => {
    const observed = extractObservedModelLimits({
      'sonnet[1m]': { contextWindow: 1_000_000, maxOutputTokens: 64_000 },
    })
    expect(
      applyObservedModelLimits(
        [{ value: 'sonnet', resolvedModel: 'claude-sonnet-4-6' }],
        observed
      )[0]?.limit
    ).toEqual({ context: 1_000_000, output: 64_000 })

    const plain = extractObservedModelLimits({
      'claude-sonnet-4-6': { contextWindow: 200_000, maxOutputTokens: 32_000 },
    })
    expect(
      applyObservedModelLimits(
        [{ value: 'sonnet[1m]', resolvedModel: 'claude-sonnet-4-6' }],
        plain
      )[0]?.limit
    ).toEqual({ context: 200_000, output: 32_000 })
    expect(normalizeClaudeModelID('claude-sonnet-4-6[1m]')).toBe('claude-sonnet-4-6')
  })

  it('prefers observed Ollama session limits while retaining existing fields', () => {
    const rows = ollamaModels([
      {
        name: 'gemma4:26b',
        details: { family: 'gemma4', context_length: 262_144 },
        capabilities: ['completion', 'tools'],
      },
    ])
    const observed = extractObservedModelLimits({
      'gemma4:26b': { contextWindow: 32_768, maxOutputTokens: 0 },
    })
    const [row] = applyObservedModelLimits(rows, observed)
    expect(row).toMatchObject({
      value: 'gemma4:26b',
      family: 'gemma4',
      capabilities: { tools: true, input: ['text'], temperature: true },
      limit: { context: 32_768, output: 4_096 },
    })
  })

  it('never emits non-positive limits and keeps defaults for unobserved rows', () => {
    const resolved = resolveModelLimit({ context: 0, output: -1 })
    expect(resolved).toEqual({ context: 200_000, output: 64_000 })
    expect(
      applyObservedModelLimits([{ value: 'broken', limit: { context: 0, output: 0 } }], {})[0]
        ?.limit
    ).toEqual({ context: 200_000, output: 64_000 })
  })
})

describe('Claude model list limits', () => {
  it('refreshes modelList limits after observation', () => {
    const observed = extractObservedModelLimits({
      'claude-sonnet-4-6-20260101': {
        contextWindow: 1_000_000,
        maxOutputTokens: 64_000,
        canonicalModel: 'claude-sonnet-4-6',
      },
    })
    const refreshed = { ...catalog, models: applyObservedModelLimits(catalog.models, observed) }
    const result = modelList(refreshed, '/tmp')
    expect(result.data.find((model) => model.id === 'sonnet')?.limit).toEqual({
      context: 1_000_000,
      output: 64_000,
    })
    expect(result.data.find((model) => model.id === 'haiku')?.limit).toEqual({
      context: 200_000,
      output: 64_000,
    })

    const invalidOnly = extractObservedModelLimits({
      'claude-sonnet-4-6-20260101': {
        contextWindow: 0,
        maxOutputTokens: Number.NaN,
        canonicalModel: 'claude-sonnet-4-6',
      },
    })
    const unchanged = {
      ...catalog,
      models: applyObservedModelLimits(catalog.models, invalidOnly),
    }
    expect(modelList(unchanged, '/tmp').data.find((model) => model.id === 'sonnet')?.limit).toEqual(
      { context: 200_000, output: 64_000 }
    )
  })
})
