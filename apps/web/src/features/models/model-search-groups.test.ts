import { describe, expect, it } from 'vitest'
import { searchModelGroups } from '@/features/models/model-search-groups'

type Row = { name: string; providerID: string; harnessKind?: string }

const documentFor = (row: Row) => ({
  name: row.name,
  providerID: row.providerID,
  harnessKind: row.harnessKind,
})

describe('searchModelGroups', () => {
  const groups = [
    {
      provider: 'anthropic',
      models: [
        { name: 'Claude Sonnet 4.5', providerID: 'anthropic' },
        { name: 'Claude Opus 4.1', providerID: 'anthropic' },
      ],
    },
    {
      provider: 'openai',
      models: [{ name: 'GPT-5', providerID: 'openai' }],
    },
    {
      provider: 'google',
      models: [{ name: 'Gemini 2.5 Pro', providerID: 'google' }],
    },
  ]

  it('keeps the supplied group and model order for an empty query', () => {
    expect(searchModelGroups(groups, '', documentFor)).toEqual(groups)
    expect(searchModelGroups(groups, '  - / ', documentFor)).toEqual(groups)
  })

  it('filters from the first character and drops empty groups', () => {
    expect(searchModelGroups(groups, 's', documentFor)).toEqual([
      {
        provider: 'anthropic',
        models: [{ name: 'Claude Sonnet 4.5', providerID: 'anthropic' }],
      },
    ])
  })

  it('does not match letters scattered across a model or its metadata', () => {
    expect(searchModelGroups(groups, 'sonn', documentFor)).toHaveLength(1)
    expect(searchModelGroups(groups, 'sl', documentFor)).toEqual([])
  })

  it('ranks the best model within a group and the strongest group first', () => {
    const result = searchModelGroups(groups, 'pro', documentFor)
    expect(result.map((group) => group.provider)).toEqual(['google'])
    expect(result[0]?.models.map((model) => model.name)).toEqual(['Gemini 2.5 Pro'])
  })

  it('matches different query words against different fields', () => {
    const result = searchModelGroups(groups, 'claude opus', documentFor)
    expect(result).toEqual([
      {
        provider: 'anthropic',
        models: [{ name: 'Claude Opus 4.1', providerID: 'anthropic' }],
      },
    ])
  })

  it('ranks a display-name match above a provider-only match', () => {
    const result = searchModelGroups(
      [
        { provider: 'alpha', models: [{ name: 'Other', providerID: 'alpha' }] },
        { provider: 'beta', models: [{ name: 'Alpha Model', providerID: 'beta' }] },
      ],
      'alpha',
      documentFor
    )
    expect(result.map((group) => group.provider)).toEqual(['beta', 'alpha'])
  })
})
