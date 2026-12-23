import { describe, expect, it, vi } from 'vitest'
import { OnDemandCache } from './on-demand-cache.ts'

function setup() {
  let now = 1_000
  const cache = new OnDemandCache<string>(5_000, () => now)
  return { cache, advance: (ms: number) => (now += ms) }
}

describe('OnDemandCache', () => {
  it('reuses a fresh value, reloads a stale one, and always obeys force', async () => {
    const { cache, advance } = setup()
    const fetch = vi.fn(async () => `value ${fetch.mock.calls.length}`)
    expect(cache.get('a')).toEqual({ loading: false })

    await cache.load('a', fetch)
    await cache.load('a', fetch)
    expect(fetch).toHaveBeenCalledTimes(1)
    await cache.load('a', fetch, { force: true })
    expect(fetch).toHaveBeenCalledTimes(2)

    advance(5_000)
    const reload = cache.load('a', fetch)
    expect(cache.get('a')).toMatchObject({ value: 'value 2', loading: true })
    await reload
    expect(cache.get('a')).toEqual({ value: 'value 3', loadedAt: 6_000, loading: false })
  })

  it('shares one request between concurrent loads', async () => {
    const { cache } = setup()
    const fetch = vi.fn(async () => 'value')
    await Promise.all([cache.load('a', fetch), cache.load('a', fetch, { force: true })])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the value beside an error and retries on the next load', async () => {
    const { cache } = setup()
    await cache.load('a', async () => 'value')
    const failure = new Error('down')
    await cache.load('a', () => Promise.reject(failure), { force: true })
    expect(cache.get('a')).toMatchObject({ value: 'value', error: failure, loading: false })
    await cache.load('a', async () => 'again')
    expect(cache.get('a').value).toBe('again')
    expect(cache.get('a').error).toBeUndefined()
  })

  it('drops an older response after a newer value arrives', async () => {
    const { cache } = setup()
    let finish: (value: string) => void = () => {}
    const load = cache.load('a', () => new Promise<string>((resolve) => (finish = resolve)))
    cache.put('a', 'stopped')
    finish('old')
    await load
    expect(cache.get('a').value).toBe('stopped')
  })

  it('asks again after an invalidation while the value stays readable', async () => {
    const { cache } = setup()
    const fetch = vi.fn(async () => 'value')
    await cache.load('a', fetch)
    cache.invalidate('a')
    expect(cache.get('a')).toEqual({ value: 'value', loading: false })
    await cache.load('a', fetch)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
