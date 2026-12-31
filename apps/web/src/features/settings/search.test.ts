import { describe, expect, it } from 'vitest'
import {
  buildSettingsIndex,
  searchSettings,
  type SettingsSearchContext,
} from '@/features/settings/search'
import { SETTINGS_SECTIONS } from '@/features/settings/sections'

const context: SettingsSearchContext = {
  isTouchDevice: false,
  desktopAlerts: true,
  isDesktop: false,
  installed: false,
  themeNames: ['Clara', 'Tokyo Night'],
  spaces: [{ id: 'space-1', name: 'Café' }],
}

function find(query: string, overrides: Partial<SettingsSearchContext> = {}) {
  const index = buildSettingsIndex({ ...context, ...overrides })
  return searchSettings(query, SETTINGS_SECTIONS, index).flatMap((group) =>
    group.entries.map((entry) => entry.id)
  )
}

describe('settings search', () => {
  it('returns nothing for a blank query', () => {
    expect(find('   ')).toEqual([])
  })

  it('lists a whole section when its name matches', () => {
    expect(find('advanced')).toEqual(['server', 'app', 'clear-cache'])
  })

  it('finds a setting by title, related word, and out-of-order words', () => {
    expect(find('hold phone')).toEqual(['hold-phone-alerts'])
    expect(find('palette')).toContain('color-theme')
    expect(find('background animation')).toEqual(['animated-background'])
    expect(find('display COST')).toEqual(['cost-display', 'sync:preferences'])
    expect(find('snooze')).toEqual(['snooze-time'])
    expect(find('auto approve')).toEqual(['yolo'])
    expect(find('shortcut hints').sort()).toEqual(['shortcut-hints', 'sync:preferences'])
    expect(find('which key')).toEqual(['shortcut-hints'])
  })

  it('finds themes and Spaces, ignoring accents', () => {
    expect(find('tokyo')).toEqual(['color-theme'])
    expect(find('cafe')).toEqual(['space:space-1'])
  })

  it('groups voice and wake word settings under Voice', () => {
    const index = buildSettingsIndex(context)
    const groups = searchSettings('voice', SETTINGS_SECTIONS, index)
    expect(groups).toHaveLength(1)
    expect(groups[0]?.section).toMatchObject({ value: 'voice', label: 'Voice' })
    expect(groups[0]?.entries.map((entry) => entry.id)).toEqual([
      'voice-input',
      'voice-output',
      'wake-word',
    ])
  })

  it('leaves out sections and settings this device does not show', () => {
    const touch = { isTouchDevice: true, desktopAlerts: false }
    expect(find('desktop notifications', touch)).toEqual([])
    expect(find('hold phone', touch)).toEqual([])
    expect(find('push', { isDesktop: true })).not.toContain('push-notifications')
    expect(find('clear cached', { installed: true })).toEqual([])
    expect(find('dictation')).toEqual(['voice-input'])
    expect(find('tts')).toEqual(['voice-output'])
    expect(find('always speak')).toEqual(['voice-output'])
    expect(find('voice output')).toEqual(['voice-output'])
    expect(find('playback')).toEqual(['voice-output'])
    expect(find('blab')).toEqual(['voice-output', 'wake-word'])
    expect(find('wake-word')).toEqual(['wake-word'])
    expect(find('wake word')).toEqual(['wake-word'])
    expect(find('hands free')).toEqual(['wake-word'])
    expect(find('quit')).toEqual([])
    expect(find('quit', { isDesktop: true })).toEqual(['close-warning'])
    expect(find('closing running', { isDesktop: true })).toEqual(['close-warning'])
    expect(find('background jobs', { isDesktop: true })).toEqual(['close-warning'])
    expect(find('background jobs')).toEqual([])

    const withoutSync = SETTINGS_SECTIONS.filter((section) => section.value !== 'sync')
    const groups = searchSettings('sync', withoutSync, buildSettingsIndex(context))
    expect(groups.map((group) => group.section.value)).not.toContain('sync')
  })

  it('keeps entry ids unique', () => {
    const ids = buildSettingsIndex(context).map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
