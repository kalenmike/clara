import { describe, expect, it } from 'vitest'
import type { ClaraPlanUsage, ClaraThread } from '@clara/api-contract'
import { planUsageForThread } from './plan-usage'

const GO: ClaraPlanUsage = {
  providerID: 'opencode-go',
  plan: 'OpenCode Go',
  windows: [{ id: 'weekly', label: 'Weekly limit', usedPercent: 4 }],
}

function thread(providerID?: string): Pick<ClaraThread, 'model'> {
  return providerID ? { model: { id: 'm', providerID } } : {}
}

describe('planUsageForThread', () => {
  it('keeps usage only for the provider the plan pays for', () => {
    expect(planUsageForThread(GO, thread('opencode-go'), undefined)).toBe(GO)
    expect(planUsageForThread(GO, thread('openai'), undefined)).toBeUndefined()
  })

  it('assumes the default model only when the harness serves one provider', () => {
    const go = { providerID: 'opencode-go' }
    expect(planUsageForThread(GO, thread(), [go, go])).toBe(GO)
    expect(planUsageForThread(GO, thread(), [go, { providerID: 'openai' }])).toBeUndefined()
    expect(planUsageForThread(GO, thread(), [])).toBeUndefined()
    expect(planUsageForThread(GO, thread(), undefined)).toBeUndefined()
  })

  it('has nothing to show without a plan, windows, or thread', () => {
    expect(planUsageForThread(null, thread('opencode-go'), undefined)).toBeUndefined()
    expect(planUsageForThread(GO, undefined, undefined)).toBeUndefined()
    expect(
      planUsageForThread({ ...GO, windows: [] }, thread('opencode-go'), undefined)
    ).toBeUndefined()
  })
})
