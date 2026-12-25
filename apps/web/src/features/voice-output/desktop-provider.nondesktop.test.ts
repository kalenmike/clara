import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/runtime', () => ({ isDesktop: false }))

import { desktopSpeechBackends, desktopProvider } from './desktop-provider'

describe('desktop speech outside the desktop shell', () => {
  it('has no provider and refuses backend calls', async () => {
    expect(desktopProvider('blab')).toBeUndefined()
    await expect(desktopSpeechBackends()).rejects.toMatchObject({ code: 'unsupported' })
  })
})
