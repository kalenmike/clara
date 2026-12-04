import { describe, expect, it } from 'vitest'
import {
  selectedVariant,
  stageAgent,
  stageVariant,
  stagedVariantMatchesModel,
} from './composer-staging'

const MODEL = { id: 'claude', providerID: 'anthropic' }

describe('composer staging', () => {
  it('stages an agent only when it differs from the session agent', () => {
    expect(stageAgent('build', 'plan')).toBe('plan')
    expect(stageAgent('build', 'build')).toBeUndefined()
  })

  it('stages a variant with the model it belongs to', () => {
    expect(stageVariant(MODEL, 'default', 'high')).toEqual({
      variant: 'high',
      modelID: 'claude',
      providerID: 'anthropic',
    })
    expect(stageVariant(MODEL, 'high', 'high')).toBeUndefined()
    expect(stageVariant(undefined, 'default', 'high')).toBeUndefined()
  })

  it('drops a staged variant when the session model changes', () => {
    const staged = { variant: 'high', modelID: 'claude', providerID: 'anthropic' }

    expect(stagedVariantMatchesModel(staged, MODEL)).toBe(true)
    expect(stagedVariantMatchesModel(staged, { id: 'gpt', providerID: 'openai' })).toBe(false)
    expect(selectedVariant(staged, { id: 'gpt', providerID: 'openai', variant: 'low' })).toBe('low')
  })

  it('shows the staged variant while it matches the model', () => {
    const staged = { variant: 'high', modelID: 'claude', providerID: 'anthropic' }

    expect(selectedVariant(staged, { ...MODEL, variant: 'default' })).toBe('high')
    expect(selectedVariant(undefined, { ...MODEL, variant: 'low' })).toBe('low')
    expect(selectedVariant(undefined, MODEL)).toBe('default')
  })
})
