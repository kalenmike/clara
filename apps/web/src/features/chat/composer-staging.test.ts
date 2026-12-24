import { describe, expect, it } from 'vitest'
import { sameModel, stageAgent, stageModel } from './composer-staging'

const MODEL = { id: 'claude', providerID: 'anthropic' }

describe('composer staging', () => {
  it('stages an agent only when it differs from the thread agent', () => {
    expect(stageAgent('build', 'plan')).toBe('plan')
    expect(stageAgent('build', 'build')).toBeUndefined()
  })

  it('stages another model or variant and drops a return to the current one', () => {
    const high = { ...MODEL, variant: 'high' }
    expect(stageModel(MODEL, high)).toEqual(high)
    expect(stageModel(high, high)).toBeUndefined()
    expect(stageModel(high, { ...MODEL, variant: 'default' })).toEqual(MODEL)
    expect(stageModel(MODEL, { id: 'gpt', providerID: 'openai' })).toEqual({
      id: 'gpt',
      providerID: 'openai',
    })
    expect(stageModel(undefined, MODEL)).toEqual(MODEL)
  })

  it('treats a missing variant as the default one', () => {
    expect(sameModel(MODEL, { ...MODEL, variant: 'default' })).toBe(true)
    expect(sameModel(undefined, MODEL)).toBe(false)
  })
})
