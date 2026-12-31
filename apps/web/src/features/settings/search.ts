import {
  ATTENTION_DESCRIPTIONS,
  ATTENTION_KINDS,
  ATTENTION_LABELS,
} from '@/features/notifications/attention'
import type { SettingsSection, SettingsTab } from '@/features/settings/sections'
import { SETTINGS_SHORTCUTS } from '@/features/settings/shortcuts'
import { SYNC_CATEGORY_INFO } from '@/features/sync/categories'
import { SYNC_STANDALONE_INFO } from '@/features/sync/standalone'

export type SettingsSearchEntry = {
  /** Unique within the index, and the React key of the result. */
  id: string
  section: SettingsTab
  title: string
  description?: string
  /** Words people type for this setting that its visible copy does not use. */
  keywords?: string
  /** DOM id of the control, revealed once its section is open. */
  anchor?: string
  /** Set for a Space, which opens its own detail instead of an anchor. */
  spaceID?: string
  /** Rendered only while Simplify settings is off. */
  detail?: boolean
}

export type SettingsSearchContext = {
  isTouchDevice: boolean
  /** The desktop notification row stays on touch devices that enabled it. */
  desktopAlerts: boolean
  /** The desktop shell has no web push and no cached app data to clear. */
  isDesktop: boolean
  installed: boolean
  themeNames: readonly string[]
  spaces: ReadonlyArray<{ id: string; name: string }>
}

export type SettingsSearchGroup = { section: SettingsSection; entries: SettingsSearchEntry[] }

export const syncAnchor = (id: string) => `setting-sync-${id}`
export const soundAnchor = (kind: string) => `setting-sound-${kind}`
export const shortcutAnchor = (index: number) => `setting-shortcut-${index}`

export function buildSettingsIndex(context: SettingsSearchContext): SettingsSearchEntry[] {
  const entries: Array<SettingsSearchEntry | false> = [
    {
      id: 'mode',
      section: 'appearance',
      title: 'Mode',
      description: 'Follow light, dark, or your system.',
      keywords: 'theme night',
      anchor: 'setting-theme-mode',
    },
    {
      id: 'color-theme',
      section: 'appearance',
      title: 'Color theme',
      description: 'Choose, browse, or import a color theme.',
      keywords: `palette gallery custom ${context.themeNames.join(' ')}`,
      anchor: 'setting-color-theme',
    },
    {
      id: 'animated-background',
      section: 'appearance',
      title: 'Use animated background',
      description: 'Show falling glyphs behind the start view and threads.',
      keywords: 'animation matrix rain motion effect',
      anchor: 'setting-animated-background',
    },
    {
      id: 'message-text-size',
      section: 'appearance',
      title: 'Message text size',
      description: 'Make text in thread messages smaller or larger.',
      keywords: 'font text reading accessibility size larger smaller zoom',
      anchor: 'setting-message-text-size',
    },
    {
      id: 'ui-size',
      section: 'appearance',
      title: 'Interface size',
      description: 'Scale the whole interface while keeping crisp borders and shadows.',
      keywords: 'display scale zoom accessibility font text larger smaller layout spacing icons',
      anchor: 'setting-ui-size',
    },
    {
      id: 'spaces',
      section: 'spaces',
      title: 'All spaces',
      description: 'Browse, add, rename, archive, and delete Spaces.',
      keywords: 'projects archived new',
    },
    ...context.spaces.map((space): SettingsSearchEntry => ({
      id: `space:${space.id}`,
      section: 'spaces',
      title: space.name,
      description: 'Open this Space.',
      spaceID: space.id,
    })),
    {
      id: 'default-mode',
      section: 'preferences',
      title: 'Default mode',
      description: 'Choose how a new thread starts.',
      keywords: 'plan act last used',
      anchor: 'setting-default-mode',
    },
    {
      id: 'yolo',
      section: 'preferences',
      title: 'YOLO',
      description: 'Approve every permission request from every harness, including plans.',
      keywords: 'auto accept automatic allow always approval permissions bypass skip',
      anchor: 'setting-yolo',
    },
    {
      id: 'snooze-time',
      section: 'preferences',
      title: 'Snooze time',
      description: 'Choose how long a snoozed thread stays out of Attention.',
      keywords: 'duration timer remind return later minutes hours days week',
      anchor: 'setting-snooze-time',
    },
    {
      id: 'thread-resume',
      section: 'preferences',
      title: 'Resume interrupted threads',
      description: 'Continue threads that were cut off when their adapter stopped or Clara closed.',
      keywords: 'restart auto start killed stopped offline adapter continue retry crash',
      anchor: 'setting-thread-resume',
    },
    {
      id: 'attention-dimming',
      section: 'preferences',
      title: 'Attention dimming',
      description:
        'Fade older Attention threads in the sidebar without snoozing or archiving them.',
      keywords: 'decay fade old stale sidebar opacity attention inbox dim',
      anchor: 'setting-attention-dimming',
    },
    {
      id: 'cost-display',
      section: 'preferences',
      title: 'Cost display',
      description: 'Estimate a zero reported cost from model prices when possible.',
      keywords: 'actual estimated missing zero unavailable money tokens usage',
      anchor: 'setting-cost-display',
    },
    context.isDesktop && {
      id: 'close-warning',
      section: 'preferences',
      title: 'Closing with running threads',
      description:
        'Choose what happens to running threads and background jobs when you close Clara.',
      keywords:
        'close quit exit running thread background job job command process subagent warn warning prompt ask end kill stop leave',
      anchor: 'setting-close-warning',
    },
    {
      id: 'voice-input',
      section: 'voice',
      title: 'Voice input',
      description: 'Dictate messages with a microphone button in the composer.',
      keywords: 'speech text dictation push to talk mic hex',
      anchor: 'setting-voice-input',
    },
    {
      id: 'voice-output',
      section: 'voice',
      title: 'Voice output',
      description: 'Read assistant replies aloud with the speech service on your hub.',
      keywords: 'tts text to speech speak audio blab always speak hub playback stream device',
      anchor: 'setting-voice-output',
    },
    {
      id: 'wake-word',
      section: 'voice',
      title: 'Wake word',
      description: 'Start voice input by saying a wake word, optionally sending after silence.',
      keywords:
        'wake-word wake word hands free microphone listening voice activation blab auto send automatically silence',
      anchor: 'setting-wake-word',
    },
    {
      id: 'models',
      section: 'models',
      title: 'Model visibility',
      description: 'Choose which providers and models appear in the composer.',
      keywords: 'harness free paid hide show enable disable',
      anchor: 'setting-models',
    },
    context.desktopAlerts && {
      id: 'desktop-notifications',
      section: 'notifications',
      title: 'Desktop notifications',
      description: 'Show a system notification when a thread needs you.',
      keywords: 'alerts browser permission test',
      anchor: 'setting-desktop-notifications',
    },
    !context.isDesktop && {
      id: 'push-notifications',
      section: 'notifications',
      title: 'Push notifications',
      description: 'Receive alerts when Clara is closed or in the background.',
      keywords: 'phone mobile test',
      anchor: 'setting-push-notifications',
    },
    !context.isTouchDevice && {
      id: 'hold-phone-alerts',
      section: 'notifications',
      title: 'Hold phone alerts',
      description: 'Stop mobile pushes while you are active in this window.',
      keywords: 'idle inactivity minutes notifications',
      anchor: 'setting-hold-phone-alerts',
    },
    {
      id: 'attention-sounds',
      section: 'notifications',
      title: 'Attention notification sounds',
      description: 'Play a distinct sound for each Attention state.',
      keywords: 'audio mute alert',
      anchor: 'setting-attention-sounds',
    },
    {
      id: 'volume',
      section: 'notifications',
      title: 'Sound volume',
      description: 'How loud Attention and UI sounds play.',
      keywords: 'audio mute',
      anchor: 'setting-sound-volume',
      detail: true,
    },
    ...ATTENTION_KINDS.map((kind): SettingsSearchEntry => ({
      id: `sound:${kind}`,
      section: 'notifications',
      title: `${ATTENTION_LABELS[kind]} sound`,
      description: ATTENTION_DESCRIPTIONS[kind],
      keywords: 'audio attention inbox',
      anchor: soundAnchor(kind),
      detail: true,
    })),
    {
      id: 'ui-sounds',
      section: 'notifications',
      title: 'UI sounds',
      description: 'Play a chime for UI actions, like marking a thread Done.',
      keywords: 'audio mute',
      anchor: 'setting-ui-sounds',
    },
    ...[...SYNC_CATEGORY_INFO, ...SYNC_STANDALONE_INFO].map((info): SettingsSearchEntry => ({
      id: `sync:${info.id}`,
      section: 'sync',
      title: `Sync ${info.label}`,
      description: info.description,
      keywords: 'devices share',
      anchor: syncAnchor(info.id),
    })),
    {
      id: 'shortcut-hints',
      section: 'shortcuts',
      title: 'Shortcut hints',
      description:
        'Show the next keys in a panel after pressing the leader shortcut, or turn the panel off.',
      keywords: 'which key overlay hint cheat sheet show hide leader',
      anchor: 'setting-shortcut-hints',
    },
    ...SETTINGS_SHORTCUTS.map(([keys, action], index): SettingsSearchEntry => ({
      id: `shortcut:${keys}`,
      section: 'shortcuts',
      title: action,
      description: keys,
      keywords: 'keyboard keybind hotkey',
      anchor: shortcutAnchor(index),
    })),
    {
      id: 'server',
      section: 'advanced',
      title: 'Server',
      description: 'Reconnect to the hub, or disconnect this browser.',
      keywords: 'connection harness relay url transport sign out log out',
      anchor: 'setting-server',
    },
    {
      id: 'app',
      section: 'advanced',
      title: 'App version and updates',
      description: 'The installed Clara build and its update state.',
      keywords: 'about release',
      anchor: 'setting-app',
    },
    !context.installed && {
      id: 'clear-cache',
      section: 'advanced',
      title: 'Clear cached app data',
      description: 'Reload Clara and download the current build.',
      keywords: 'reset stale storage',
      anchor: 'setting-clear-cache',
    },
  ]
  return entries.filter((entry) => entry !== false)
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/**
 * Groups the matches by section, in menu order. Every typed word must appear in
 * the setting or its section name, so a section name alone lists all it holds.
 */
export function searchSettings(
  query: string,
  sections: readonly SettingsSection[],
  index: readonly SettingsSearchEntry[]
): SettingsSearchGroup[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return sections.flatMap((section) => {
    const entries = index.filter((entry) => {
      if (entry.section !== section.value) return false
      const text = normalize(
        [section.label, entry.title, entry.description, entry.keywords].filter(Boolean).join(' ')
      )
      return words.every((word) => text.includes(word))
    })
    return entries.length > 0 ? [{ section, entries }] : []
  })
}
