import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentSdkGateway } from '../src/sdk.ts'
import { toClaudePlanUsage } from '../src/usage.ts'

const sdk = vi.hoisted(() => ({ query: vi.fn(), usage: vi.fn(), closed: vi.fn() }))

vi.mock('@anthropic-ai/claude-agent-sdk', async (original) => ({
  ...(await original<object>()),
  query: sdk.query,
}))

const RESPONSE = {
  subscription_type: 'max',
  rate_limits_available: true,
  rate_limits: {
    five_hour: { utilization: 38, resets_at: '2026-12-24T00:20:00+00:00' },
    seven_day: { utilization: 100, resets_at: null },
    seven_day_opus: null,
    model_scoped: [{ display_name: 'Fable', utilization: 12, resets_at: null }],
  },
}

describe('toClaudePlanUsage', () => {
  it('maps the plan name, windows, and reset times', () => {
    expect(toClaudePlanUsage(RESPONSE, 'anthropic')).toEqual({
      providerID: 'anthropic',
      plan: 'Claude Max',
      windows: [
        {
          id: 'five_hour',
          label: '5-hour limit',
          usedPercent: 38,
          resetsAt: Date.parse('2026-12-24T00:20:00Z'),
        },
        { id: 'seven_day', label: 'Weekly limit', usedPercent: 100, limited: true },
        { id: 'model:Fable', label: 'Weekly · Fable', usedPercent: 12 },
      ],
    })
  })

  it('falls back to the named model windows', () => {
    const usage = toClaudePlanUsage(
      { rate_limits: { seven_day_opus: { utilization: 5 }, model_scoped: [] } },
      'anthropic'
    )
    expect(usage).toMatchObject({ plan: 'Claude', windows: [{ label: 'Weekly · Opus' }] })
  })

  it.each([
    undefined,
    { rate_limits: null },
    { rate_limits: {} },
    { rate_limits: { five_hour: { utilization: null, resets_at: null } } },
  ])('returns null when nothing is readable: %j', (response) => {
    expect(toClaudePlanUsage(response, 'anthropic')).toBeNull()
  })
})

describe('AgentSdkGateway.planUsage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sdk.query.mockImplementation(() => ({
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: sdk.usage,
      return: async () => sdk.closed(),
    }))
    sdk.usage.mockResolvedValue(RESPONSE)
  })

  it('shares one read between callers, caches it, and closes the process', async () => {
    const gateway = new AgentSdkGateway({ provider: { id: 'anthropic' } })
    const [first, second] = await Promise.all([gateway.planUsage(), gateway.planUsage()])

    expect(first).toMatchObject({ plan: 'Claude Max' })
    expect(second).toBe(first)
    expect(await gateway.planUsage()).toBe(first)
    expect(sdk.query).toHaveBeenCalledTimes(1)
    expect(sdk.closed).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failure', async () => {
    const gateway = new AgentSdkGateway({ provider: { id: 'anthropic' } })
    sdk.usage.mockRejectedValueOnce(new Error('unknown control request'))

    await expect(gateway.planUsage()).rejects.toThrow()
    await expect(gateway.planUsage()).resolves.toMatchObject({ plan: 'Claude Max' })
    expect(sdk.closed).toHaveBeenCalledTimes(2)
  })

  it('never starts Claude Code for another provider', async () => {
    const gateway = new AgentSdkGateway({ provider: { id: 'bedrock' } })

    await expect(gateway.planUsage()).resolves.toBeNull()
    expect(sdk.query).not.toHaveBeenCalled()
  })
})
