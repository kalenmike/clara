import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = new Map<string, string>()

async function load() {
  vi.resetModules()
  return import('./message-text-size')
}

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  })
})

describe('message text size', () => {
  it('starts at the default size when nothing is stored', async () => {
    const { readMessageTextSize } = await load()

    expect(readMessageTextSize()).toBe('default')
  })

  it('restores a saved size and ignores an unknown stored value', async () => {
    storage.set('clara.messageTextSize', 'large')
    const first = await load()
    expect(first.readMessageTextSize()).toBe('large')

    storage.set('clara.messageTextSize', 'enormous')
    const second = await load()
    expect(second.readMessageTextSize()).toBe('default')
  })

  it('maps the five slider positions and clamps both ends', async () => {
    const { messageTextSizeAt, messageTextSizeIndex } = await load()

    expect([-2, 0, 1, 2, 3, 4, 9].map(messageTextSizeAt)).toEqual([
      'extra-small',
      'extra-small',
      'small',
      'default',
      'large',
      'extra-large',
      'extra-large',
    ])
    expect(messageTextSizeIndex('extra-small')).toBe(0)
    expect(messageTextSizeIndex('default')).toBe(2)
    expect(messageTextSizeIndex('extra-large')).toBe(4)
  })

  it('saves a valid size and tells current-tab subscribers', async () => {
    const { saveMessageTextSize, subscribeMessageTextSize } = await load()
    const listener = vi.fn()
    const unsubscribe = subscribeMessageTextSize(listener)

    saveMessageTextSize('extra-large')

    expect(storage.get('clara.messageTextSize')).toBe('extra-large')
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()

    saveMessageTextSize('small')
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
