import {
  DEFAULT_MODE_KEY,
  LAST_MODE_KEY,
  readDefaultModeState,
  readLastModeStateValue,
  saveDefaultModeState,
  saveLastModeStateValue,
} from '@/features/agents/default-mode'
import { VERBOSITY_KEY, isVerbosityValue, saveVerbosity } from '@/features/chat/verbosity'
import { ATTENTION_KINDS } from '@/features/notifications/attention'
import {
  NOTIFICATION_SETTINGS_KEY,
  readNotificationSettings,
  saveNotificationSettings,
  type NotificationSettings,
} from '@/features/notifications/settings'
import { ORCHESTRATOR_MODE_KEY, saveOrchestratorMode } from '@/features/orchestration/client-mode'
import {
  ATTENTION_DIM_KEY,
  parseAttentionDimDuration,
  saveAttentionDimDuration,
} from '@/features/threads/attention-dim'
import {
  COST_DISPLAY_KEY,
  isCostDisplaySource,
  saveCostDisplay,
} from '@/features/cost/cost-display'
import {
  SHORTCUT_HINTS_KEY,
  parseShortcutHints,
  saveShortcutHints,
} from '@/features/shortcuts/shortcut-hints'
import {
  VIM_NAVIGATION_KEY,
  parseVimNavigation,
  saveVimNavigation,
} from '@/features/navigation/vim-navigation'
import {
  HIDDEN_MODELS_KEY,
  normalizeHiddenModels,
  readHiddenModels,
  saveHiddenModels,
} from '@/features/models/visibility'
import { setActiveSpaces } from '@/features/spaces/active-spaces-store'
import {
  COLOR_THEME_KEY,
  CUSTOM_THEMES_KEY,
  applyColorThemeValue,
  applyCustomThemesValue,
  readColorThemeValue,
  readCustomThemesValue,
} from '@/features/theme/color-theme'
import {
  ACTIVE_SPACES_KEY,
  LAST_SPACE_KEY,
  THEME_KEY,
  isThemeMode,
  normalizeActiveSpaceIDs,
  saveLastSpace,
  saveTheme,
} from '@/lib/storage'
import type { ClaraSyncField } from '@clara/sdk'
import type { SyncCategory } from './categories'
import type { SyncStandalone } from './standalone'

type SyncField = ClaraSyncField

export type SyncFieldOverrides = {
  /** Applies the light/dark/system mode through next-themes. */
  themeMode?: (value: string) => boolean
}

export type SyncFieldGroups = Record<SyncCategory, SyncField[]>

export type SyncStandaloneFields = Record<SyncStandalone, SyncField>

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function themeModeField(overrides: SyncFieldOverrides): SyncField {
  return {
    key: THEME_KEY,
    read: () => {
      const value = readRaw(THEME_KEY)
      return isThemeMode(value) ? value : null
    },
    apply: (value) => {
      if (!isThemeMode(value)) return false
      if (overrides.themeMode) return overrides.themeMode(value)
      saveTheme(value)
      return true
    },
  }
}

function customThemesField(): SyncField {
  return {
    key: CUSTOM_THEMES_KEY,
    read: () => readCustomThemesValue(),
    apply: (value) => applyCustomThemesValue(value),
  }
}

function colorThemeField(): SyncField {
  return {
    key: COLOR_THEME_KEY,
    read: () => readColorThemeValue(),
    apply: (value) => applyColorThemeValue(value),
  }
}

function defaultModeField(): SyncField {
  return {
    key: DEFAULT_MODE_KEY,
    read: () => {
      const raw = readRaw(DEFAULT_MODE_KEY)
      if (!raw) return null
      try {
        if (!isRecord(JSON.parse(raw))) return null
      } catch {
        return null
      }
      return JSON.stringify(readDefaultModeState())
    },
    apply: (value) => {
      try {
        const parsed: unknown = JSON.parse(value)
        if (!isRecord(parsed) || parsed.version !== 1) return false
        saveDefaultModeState(parsed)
        return true
      } catch {
        return false
      }
    },
  }
}

function lastModeField(): SyncField {
  return {
    key: LAST_MODE_KEY,
    read: () => {
      const raw = readRaw(LAST_MODE_KEY)
      if (!raw) return null
      try {
        if (!isRecord(JSON.parse(raw))) return null
      } catch {
        return null
      }
      return JSON.stringify(readLastModeStateValue())
    },
    apply: (value) => {
      try {
        const parsed: unknown = JSON.parse(value)
        if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.harnesses)) {
          return false
        }
        saveLastModeStateValue(parsed)
        return true
      } catch {
        return false
      }
    },
  }
}

function costDisplayField(): SyncField {
  return {
    key: COST_DISPLAY_KEY,
    read: () => {
      const value = readRaw(COST_DISPLAY_KEY)
      return isCostDisplaySource(value) ? value : null
    },
    apply: (value) => {
      if (!isCostDisplaySource(value)) return false
      saveCostDisplay(value)
      return true
    },
  }
}

function attentionDimField(): SyncField {
  return {
    key: ATTENTION_DIM_KEY,
    read: () => {
      const duration = parseAttentionDimDuration(readRaw(ATTENTION_DIM_KEY))
      return duration === null ? null : String(duration)
    },
    apply: (value) => {
      const duration = parseAttentionDimDuration(value)
      if (duration === null) return false
      saveAttentionDimDuration(duration)
      return true
    },
  }
}

function shortcutHintsField(): SyncField {
  return {
    key: SHORTCUT_HINTS_KEY,
    read: () => {
      const raw = readRaw(SHORTCUT_HINTS_KEY)
      return parseShortcutHints(raw) === null ? null : raw
    },
    apply: (value) => {
      const enabled = parseShortcutHints(value)
      if (enabled === null) return false
      saveShortcutHints(enabled)
      return true
    },
  }
}

function vimNavigationField(): SyncField {
  return {
    key: VIM_NAVIGATION_KEY,
    read: () => {
      const raw = readRaw(VIM_NAVIGATION_KEY)
      return parseVimNavigation(raw) === null ? null : raw
    },
    apply: (value) => {
      const enabled = parseVimNavigation(value)
      if (enabled === null) return false
      saveVimNavigation(enabled)
      return true
    },
  }
}

function verbosityField(): SyncField {
  return {
    key: VERBOSITY_KEY,
    read: () => {
      const raw = readRaw(VERBOSITY_KEY)
      if (!raw) return null
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!isVerbosityValue(parsed)) return null
        return JSON.stringify(parsed)
      } catch {
        return null
      }
    },
    apply: (value) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      } catch {
        return false
      }
      if (!isVerbosityValue(parsed)) return false
      saveVerbosity(parsed)
      return true
    },
  }
}

function hiddenModelsField(): SyncField {
  return {
    key: HIDDEN_MODELS_KEY,
    read: () => JSON.stringify(readHiddenModels()),
    apply: (value) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      } catch {
        return false
      }
      if (!isRecord(parsed) || parsed.version !== 2 || !isRecord(parsed.harnesses)) {
        return false
      }
      saveHiddenModels(normalizeHiddenModels(parsed))
      return true
    },
  }
}

function notificationsField(): SyncField {
  return {
    key: NOTIFICATION_SETTINGS_KEY,
    read: () => {
      const raw = readRaw(NOTIFICATION_SETTINGS_KEY)
      if (!raw) return null
      try {
        if (!isRecord(JSON.parse(raw))) return null
      } catch {
        return null
      }

      const settings = readNotificationSettings()
      return JSON.stringify({
        sounds: settings.sounds,
        uiSounds: settings.uiSounds,
        volume: settings.volume,
        soundKinds: settings.soundKinds,
        deskIdleMs: settings.deskIdleMs,
      })
    },
    apply: (value) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      } catch {
        return false
      }
      if (!isRecord(parsed)) return false

      const current = readNotificationSettings()
      const next: NotificationSettings = {
        ...current,
        soundKinds: { ...current.soundKinds },
      }
      let applied = false

      if (typeof parsed.sounds === 'boolean') {
        next.sounds = parsed.sounds
        applied = true
      }
      if (typeof parsed.uiSounds === 'boolean') {
        next.uiSounds = parsed.uiSounds
        applied = true
      }
      if (typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)) {
        next.volume = parsed.volume
        applied = true
      }
      if (typeof parsed.deskIdleMs === 'number' && Number.isFinite(parsed.deskIdleMs)) {
        next.deskIdleMs = parsed.deskIdleMs
        applied = true
      }
      if (isRecord(parsed.soundKinds)) {
        for (const kind of ATTENTION_KINDS) {
          const enabled = parsed.soundKinds[kind]
          if (typeof enabled === 'boolean') {
            next.soundKinds[kind] = enabled
            applied = true
          }
        }
      }

      if (!applied) return false
      saveNotificationSettings(next)
      return true
    },
  }
}

function lastSpaceField(): SyncField {
  return {
    key: LAST_SPACE_KEY,
    read: () => {
      const raw = readRaw(LAST_SPACE_KEY)
      return raw && raw.trim() ? raw : null
    },
    apply: (value) => {
      if (!value.trim()) return false
      saveLastSpace(value)
      return true
    },
  }
}

function activeSpacesField(): SyncField {
  return {
    key: ACTIVE_SPACES_KEY,
    read: () => {
      const raw = readRaw(ACTIVE_SPACES_KEY)
      if (!raw) return null
      try {
        const parsed: unknown = JSON.parse(raw)
        return isStringArray(parsed) ? JSON.stringify(normalizeActiveSpaceIDs(parsed)) : null
      } catch {
        return null
      }
    },
    apply: (value) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(value)
      } catch {
        return false
      }
      if (!isStringArray(parsed)) return false
      setActiveSpaces(parsed)
      return true
    },
  }
}

function orchestratorModeField(): SyncField {
  return {
    key: ORCHESTRATOR_MODE_KEY,
    read: () => {
      const raw = readRaw(ORCHESTRATOR_MODE_KEY)
      return raw === 'on' || raw === 'off' ? raw : null
    },
    apply: (value) => {
      if (value !== 'on' && value !== 'off') return false
      saveOrchestratorMode(value === 'on')
      return true
    },
  }
}

export function buildSyncFields(overrides: SyncFieldOverrides = {}): SyncFieldGroups {
  return {
    theme: [themeModeField(overrides), customThemesField(), colorThemeField()],
    preferences: [
      defaultModeField(),
      lastModeField(),
      costDisplayField(),
      attentionDimField(),
      shortcutHintsField(),
      vimNavigationField(),
      verbosityField(),
    ],
    models: [hiddenModelsField()],
    notifications: [notificationsField()],
    spaces: [activeSpacesField(), lastSpaceField()],
  }
}

/** Single settings that never belong to a category group. */
export function buildStandaloneSyncFields(): SyncStandaloneFields {
  return {
    orchestratorMode: orchestratorModeField(),
  }
}
