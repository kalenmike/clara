import { beforeAll, describe, expect, it } from 'vitest'
import { VERBOSITY_KEY, readVerbosity, saveVerbosity } from '@/features/chat/verbosity'
import { HIDDEN_MODELS_KEY, readHiddenModels, saveHiddenModels } from '@/features/models/visibility'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  readNotificationSettings,
  saveNotificationSettings,
} from '@/features/notifications/settings'
import {
  ORCHESTRATOR_MODE_KEY,
  readOrchestratorMode,
  saveOrchestratorMode,
} from '@/features/orchestration/client-mode'
import {
  VIM_NAVIGATION_KEY,
  readVimNavigation,
  saveVimNavigation,
} from '@/features/navigation/vim-navigation'
import { getActiveSpaces, setActiveSpaces } from '@/features/spaces/active-spaces-store'
import {
  SHORTCUT_HINTS_KEY,
  readShortcutHints,
  saveShortcutHints,
} from '@/features/shortcuts/shortcut-hints'
import {
  ATTENTION_DIM_DURATIONS_MS,
  ATTENTION_DIM_KEY,
  readAttentionDimDuration,
  saveAttentionDimDuration,
} from '@/features/threads/attention-dim'
import { buildStandaloneSyncFields, buildSyncFields } from './fields'

const storage = new Map<string, string>()

beforeAll(() => {
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    },
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size
    },
  }
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage },
  })
})

describe('hidden models sync field', () => {
  it('shares per-harness groups as one value', () => {
    storage.clear()
    saveHiddenModels({
      version: 2,
      harnesses: {
        'harness-a': { providers: ['opencode'], models: ['openai/gpt-5'] },
      },
    })

    const field = buildSyncFields().models.find((item) => item.key === HIDDEN_MODELS_KEY)
    expect(field).toBeDefined()
    expect(JSON.parse(field!.read() as string)).toEqual({
      version: 2,
      harnesses: {
        'harness-a': { providers: ['opencode'], models: ['openai/gpt-5'] },
      },
    })

    expect(
      field!.apply(
        JSON.stringify({
          version: 2,
          harnesses: { 'harness-b': { providers: ['anthropic'], models: [] } },
        })
      )
    ).toBe(true)
    expect(readHiddenModels()).toEqual({
      version: 2,
      harnesses: { 'harness-b': { providers: ['anthropic'], models: [] } },
    })
  })

  it('rejects v1 and malformed snapshots', () => {
    storage.clear()
    const field = buildSyncFields().models.find((item) => item.key === HIDDEN_MODELS_KEY)

    expect(field!.apply('{}')).toBe(false)
    expect(field!.apply('[]')).toBe(false)
    expect(field!.apply('{')).toBe(false)
    expect(field!.apply(JSON.stringify({ providers: ['opencode'], models: [] }))).toBe(false)
  })
})

describe('verbosity sync field', () => {
  it('shares the level set and ignores the removed Focus key', () => {
    storage.clear()
    saveVerbosity({ activity: false, debug: true })

    const field = buildSyncFields().preferences.find((item) => item.key === VERBOSITY_KEY)
    expect(field).toBeDefined()
    expect(JSON.parse(field!.read() as string)).toEqual({
      activity: false,
      debug: true,
    })

    expect(field!.apply(JSON.stringify({ focus: false, activity: true, debug: false }))).toBe(true)
    expect(readVerbosity()).toEqual({ activity: true, debug: false })
  })

  it('rejects incomplete or malformed values', () => {
    storage.clear()
    const field = buildSyncFields().preferences.find((item) => item.key === VERBOSITY_KEY)

    expect(field!.apply('{}')).toBe(false)
    expect(field!.apply(JSON.stringify({ focus: true }))).toBe(false)
    expect(field!.apply(JSON.stringify({ activity: true }))).toBe(false)
    expect(field!.apply('not-json')).toBe(false)
  })
})

describe('Attention dimming sync field', () => {
  it('shares the selected duration with the preferences category', () => {
    storage.clear()
    saveAttentionDimDuration(ATTENTION_DIM_DURATIONS_MS[2])

    const field = buildSyncFields().preferences.find((item) => item.key === ATTENTION_DIM_KEY)
    expect(field).toBeDefined()
    expect(field!.read()).toBe(String(ATTENTION_DIM_DURATIONS_MS[2]))

    expect(field!.apply(String(ATTENTION_DIM_DURATIONS_MS[0]))).toBe(true)
    expect(readAttentionDimDuration()).toBe(ATTENTION_DIM_DURATIONS_MS[0])
  })

  it('rejects values that are not offered', () => {
    storage.clear()
    const field = buildSyncFields().preferences.find((item) => item.key === ATTENTION_DIM_KEY)

    expect(field!.apply('not-a-duration')).toBe(false)
    expect(field!.apply(String(2 * 24 * 60 * 60_000))).toBe(false)
    expect(field!.read()).toBeNull()
  })
})

describe('shortcut hints sync field', () => {
  it('shares the show-hints switch with the preferences category', () => {
    storage.clear()
    saveShortcutHints(false)

    const field = buildSyncFields().preferences.find((item) => item.key === SHORTCUT_HINTS_KEY)
    expect(field).toBeDefined()
    expect(field!.read()).toBe('off')

    expect(field!.apply('on')).toBe(true)
    expect(readShortcutHints()).toBe(true)
    expect(field!.read()).toBe('on')
  })

  it('rejects values that are not on or off', () => {
    storage.clear()
    const field = buildSyncFields().preferences.find((item) => item.key === SHORTCUT_HINTS_KEY)

    expect(field!.apply('yes')).toBe(false)
    expect(field!.apply('')).toBe(false)
    expect(field!.read()).toBeNull()
  })
})

describe('Vim navigation sync field', () => {
  it('shares the navigation switch with the preferences category', () => {
    storage.clear()
    saveVimNavigation(true)

    const field = buildSyncFields().preferences.find((item) => item.key === VIM_NAVIGATION_KEY)
    expect(field).toBeDefined()
    expect(field!.read()).toBe('on')

    expect(field!.apply('off')).toBe(true)
    expect(readVimNavigation()).toBe(false)
    expect(field!.read()).toBe('off')
  })

  it('rejects values that are not on or off', () => {
    storage.clear()
    const field = buildSyncFields().preferences.find((item) => item.key === VIM_NAVIGATION_KEY)

    expect(field!.apply('yes')).toBe(false)
    expect(field!.apply('')).toBe(false)
    expect(field!.read()).toBeNull()
  })
})

describe('orchestrator mode standalone field', () => {
  it('shares only the single client choice', () => {
    storage.clear()
    saveOrchestratorMode(true)

    const field = buildStandaloneSyncFields().orchestratorMode
    expect(field.key).toBe(ORCHESTRATOR_MODE_KEY)
    expect(field.read()).toBe('on')

    expect(field.apply('off')).toBe(true)
    expect(readOrchestratorMode()).toBe(false)

    expect(field.apply('not-a-mode')).toBe(false)
    expect(readOrchestratorMode()).toBe(false)
  })
})

describe('notification sync field', () => {
  it('shares sound preferences without device push or desktop state', () => {
    storage.clear()
    saveNotificationSettings({
      ...DEFAULT_NOTIFICATION_SETTINGS,
      desktop: true,
      push: true,
      sounds: false,
    })

    const field = buildSyncFields().notifications[0]
    const value = field.read()
    expect(value).not.toBeNull()
    const shared = JSON.parse(value as string) as Record<string, unknown>
    expect(shared.sounds).toBe(false)
    expect(shared).not.toHaveProperty('push')
    expect(shared).not.toHaveProperty('desktop')

    expect(field.apply(JSON.stringify({ sounds: true, volume: 0.3 }))).toBe(true)

    const local = readNotificationSettings()
    expect(local.sounds).toBe(true)
    expect(local.volume).toBe(0.3)
    expect(local.push).toBe(true)
    expect(local.desktop).toBe(true)
  })

  it('leaves the device fields untouched when a server subset arrives', () => {
    storage.clear()
    saveNotificationSettings({
      ...DEFAULT_NOTIFICATION_SETTINGS,
      desktop: true,
      push: true,
      uiSounds: true,
    })

    const field = buildSyncFields().notifications[0]
    expect(field.apply(JSON.stringify({ uiSounds: false, soundKinds: { review: false } }))).toBe(
      true
    )

    const local = readNotificationSettings()
    expect(local.uiSounds).toBe(false)
    expect(local.soundKinds.review).toBe(false)
    expect(local.push).toBe(true)
    expect(local.desktop).toBe(true)
  })
})

describe('spaces sync fields', () => {
  it('shares only the pinned spaces and the active space', () => {
    expect(buildSyncFields().spaces.map((field) => field.key)).toEqual([
      'clara.activeSpaces',
      'clara.lastSpace',
    ])
  })

  it('keeps the pinned order and updates the live list', () => {
    storage.clear()
    const [field] = buildSyncFields().spaces
    expect(field.read()).toBeNull()

    setActiveSpaces(['b', 'a'])
    expect(field.read()).toBe('["b","a"]')

    expect(field.apply('["c","a","b"]')).toBe(true)
    expect(getActiveSpaces()).toEqual(['c', 'a', 'b'])
  })

  it('rejects malformed pinned lists', () => {
    storage.clear()
    setActiveSpaces(['kept'])
    const [field] = buildSyncFields().spaces

    for (const value of ['not-json', '{}', '"a"', '["a",3]']) {
      expect(field.apply(value)).toBe(false)
    }
    expect(getActiveSpaces()).toEqual(['kept'])
  })
})

describe('theme sync fields', () => {
  it('shares only mode and the active theme document', () => {
    const keys = buildSyncFields().theme.map((field) => field.key)

    expect(keys).toEqual(['clara.theme', 'clara.activeTheme'])
  })

  it('applies a full active theme document and rejects catalog payloads', () => {
    storage.clear()
    const field = buildSyncFields().theme.find((item) => item.key === 'clara.activeTheme')
    expect(field).toBeDefined()

    const active = {
      version: 1,
      id: 'custom-deadbeef',
      theme: {
        name: 'Aurora',
        radius: 'soft',
        light: {
          background: '#ffffff',
          foreground: '#111111',
          primary: '#aa0000',
          'primary-foreground': '#ffffff',
          'markdown-heading': '#aa0000',
        },
        dark: {
          background: '#000000',
          foreground: '#eeeeee',
          primary: '#ff0000',
          'primary-foreground': '#000000',
          'markdown-heading': '#ff0000',
        },
      },
    }
    expect(field!.apply(JSON.stringify(active))).toBe(true)
    expect(storage.get('clara.colorTheme')).toBe('custom-deadbeef')
    expect(JSON.parse(field!.read() as string)).toMatchObject({
      id: 'custom-deadbeef',
      theme: { radius: 'soft', dark: { 'markdown-heading': '#ff0000' } },
    })

    expect(field!.apply(JSON.stringify({ version: 1, themes: [] }))).toBe(false)
  })
})

describe('device-local fields', () => {
  it('does not sync wake word settings', () => {
    const keys = Object.values(buildSyncFields())
      .flat()
      .map((field) => field.key)
    expect(keys).not.toContain('clara.wakeWord')
  })
})
