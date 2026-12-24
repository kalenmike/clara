import { describe, expect, it, vi } from 'vitest'
import {
  createCommandHost,
  Onboarding,
  OnboardingError,
  type HubClaimInput,
  type HubStatus,
  type OnboardingHost,
  type OnboardingOptions,
} from '../src/index.ts'

const input: HubClaimInput = { username: 'kim', password: 'a long password', startAtLogin: true }
const claimed = {
  username: 'kim',
  login: { token: 'login', remember: true },
  pairingCode: 'clara1_code',
}

function setup(host: Partial<OnboardingHost>, options: Partial<OnboardingOptions> = {}) {
  const connect = vi.fn(async (_code: string) => {})
  const onLogin = vi.fn()
  const onWarning = vi.fn()
  const onboarding = new Onboarding({
    host: {
      status: async () => ({ state: 'needs-owner' }),
      start: async () => ({ state: 'ready' }),
      claim: async () => claimed,
      ...host,
    },
    connect,
    onLogin,
    onWarning,
    ...options,
  })
  return { onboarding, connect, onLogin, onWarning }
}

describe('Onboarding', () => {
  it.each([
    ['not-installed', 'install'],
    ['outdated', 'update'],
    ['needs-owner', 'account'],
    ['reset-pending', 'reset'],
    ['stopped', 'start'],
    ['ready', 'code'],
    ['adapter-host', 'code'],
  ] as const)('shows the right step for a %s hub', async (state, step) => {
    const { onboarding, connect } = setup({ status: async () => ({ state }) })
    await onboarding.check()
    expect(onboarding.getSnapshot()).toMatchObject({ step, busy: false, error: null })
    expect(connect).not.toHaveBeenCalled()
  })

  it('creates the account, stores the login, and connects without asking', async () => {
    const { onboarding, connect, onLogin } = setup({})
    await onboarding.check()
    await onboarding.claim(input)
    expect(onLogin).toHaveBeenCalledWith({ token: 'login', remember: true, username: 'kim' })
    expect(connect).toHaveBeenCalledWith('clara1_code')
    expect(onboarding.getSnapshot()).toMatchObject({ step: 'done', busy: false })
    expect(JSON.stringify(onboarding.getSnapshot())).not.toContain(input.password)
  })

  it('keeps the form and shows the reason when the account is refused', async () => {
    const { onboarding, connect } = setup({
      claim: async () => {
        throw new OnboardingError('token_required', 'Enter the setup token')
      },
    })
    await onboarding.check()
    await onboarding.claim(input)
    expect(onboarding.getSnapshot()).toEqual({
      step: 'account',
      busy: false,
      error: 'Enter the setup token',
      tokenRequired: true,
    })
    expect(connect).not.toHaveBeenCalled()
  })

  it('falls back to a code when someone else claimed the hub first', async () => {
    const { onboarding } = setup({
      claim: async () => {
        throw new OnboardingError('already_claimed', 'This hub already has an account.')
      },
    })
    await onboarding.check()
    await onboarding.claim(input)
    expect(onboarding.getSnapshot().step).toBe('code')
  })

  it('retries a failed connection with the same code and no second account', async () => {
    const claim = vi.fn(async () => claimed)
    const connect = vi.fn(async (_code: string) => {}).mockRejectedValueOnce(new Error('No answer'))
    const { onboarding } = setup({ claim }, { connect })
    await onboarding.check()
    await onboarding.claim(input)
    expect(onboarding.getSnapshot()).toMatchObject({ step: 'connect-failed', error: 'No answer' })
    await onboarding.retry()
    expect(onboarding.getSnapshot().step).toBe('done')
    expect(claim).toHaveBeenCalledTimes(1)
    expect(connect).toHaveBeenCalledTimes(2)
  })

  it('explains an account that could not be paired', async () => {
    const { onboarding, onLogin, connect } = setup({
      claim: async () => ({ ...claimed, pairingCode: undefined, warning: 'No listener.' }),
    })
    await onboarding.check()
    await onboarding.claim(input)
    expect(onLogin).toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()
    expect(onboarding.getSnapshot().error).toContain('No listener.')
  })

  it('reports optional failures without stopping', async () => {
    const { onboarding, onWarning } = setup({
      claim: async () => ({ ...claimed, warning: 'No login service' }),
    })
    await onboarding.check()
    await onboarding.claim(input)
    expect(onWarning).toHaveBeenCalledWith('No login service')
    expect(onboarding.getSnapshot().step).toBe('done')
  })

  it('ignores a check that answers after the user chose the code form', async () => {
    let answer: (status: HubStatus) => void = () => {}
    const { onboarding } = setup({ status: () => new Promise((resolve) => (answer = resolve)) })
    const checking = onboarding.check()
    onboarding.useCode()
    answer({ state: 'needs-owner' })
    await checking
    expect(onboarding.getSnapshot().step).toBe('code')
  })
})

describe('createCommandHost', () => {
  it('turns a missing or old command into a state', async () => {
    const failing = (code: string) =>
      createCommandHost(async () => {
        // A native bridge rejects with a plain object, not an Error.
        throw { code, message: 'no' } as unknown
      })
    expect(await failing('not_installed').status()).toEqual({ state: 'not-installed' })
    expect(await failing('outdated').status()).toEqual({ state: 'outdated' })
    await expect(failing('timeout').status()).rejects.toMatchObject({ code: 'timeout' })
  })

  it('reads errors and refuses answers it does not understand', async () => {
    const host = (answer: unknown) => createCommandHost(async () => answer)
    await expect(
      host({ error: { code: 'invalid_password', message: 'Too short' } }).claim(input)
    ).rejects.toMatchObject({ code: 'invalid_password', message: 'Too short' })
    await expect(host({ state: 'surprise' }).status()).rejects.toMatchObject({ code: 'unreadable' })
    await expect(host({ username: 'kim' }).claim(input)).rejects.toMatchObject({
      code: 'unreadable',
    })
    expect(await host(claimed).claim(input)).toEqual(claimed)
  })
})
