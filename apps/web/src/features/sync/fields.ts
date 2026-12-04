import {
  AGENT_DEFAULT_KEY,
  LAST_AGENT_KEY,
  readDefaultAgentState,
  readLastAgentState,
  saveDefaultAgentState,
  saveLastAgentState,
} from '@/features/agents/default-agent'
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
  COST_DISPLAY_KEY,
  isCostDisplaySource,
  saveCostDisplay,
} from '@/features/cost/cost-display'
import {
  HIDDEN_MODELS_KEY,
  normalizeHiddenModels,
  readHiddenModels,
  saveHiddenModels,
} from '@/features/models/visibility'
import {
  SHOW_ARCHIVED_PROJECTS_KEY,
  saveShowArchivedProjects,
} from '@/features/projects/show-archived-projects'
import {
  SHOW_EMPTY_PROJECTS_KEY,
  saveShowEmptyProjects,
} from '@/features/projects/show-empty-projects'
import {
  USER_PROFILE_KEY,
  applyUserProfileValue,
  readUserProfileValue,
} from '@/features/profile/user-profile'
import {
  SESSION_WORDING_KEY,
  readSessionWording,
  saveSessionWording,
} from '@/features/sessions/wording'
import {
  COLOR_THEME_KEY,
  CUSTOM_THEMES_KEY,
  applyColorThemeValue,
  applyCustomThemesValue,
  readColorThemeValue,
  readCustomThemesValue,
} from '@/features/theme/color-theme'
import {
  LAST_PROJECT_KEY,
  MONITOR_INBOX_KEY,
  THEME_KEY,
  isThemeMode,
  saveInboxMonitor,
  saveLastProject,
  saveTheme,
} from '@/lib/storage'
import type { ClaraSyncField } from '@clara/sdk'
import type { SyncCategory } from './categories'
import type { SyncStandalone } from './standalone'

export type SyncField = ClaraSyncField

export type SyncFieldOverrides = {
  /** Applies the light/dark/system mode through next-themes. */
  themeMode?: (value: string) => boolean
  /** Applies the Inbox monitor through its React provider. */
  inboxMonitor?: (active: boolean) => boolean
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

function userProfileField(): SyncField {
  return {
    key: USER_PROFILE_KEY,
    read: () => readUserProfileValue(),
    apply: (value) => applyUserProfileValue(value),
  }
}

function defaultAgentField(): SyncField {
  return {
    key: AGENT_DEFAULT_KEY,
    read: () => {
      const raw = readRaw(AGENT_DEFAULT_KEY)
      if (!raw) return null
      try {
        if (!isRecord(JSON.parse(raw))) return null
      } catch {
        return null
      }
      return JSON.stringify(readDefaultAgentState())
    },
    apply: (value) => {
      try {
        const parsed: unknown = JSON.parse(value)
        if (!isRecord(parsed) || parsed.version !== 2 || !isRecord(parsed.harnesses)) {
          return false
        }
        saveDefaultAgentState(parsed)
        return true
      } catch {
        return false
      }
    },
  }
}

function lastAgentField(): SyncField {
  return {
    key: LAST_AGENT_KEY,
    read: () => {
      const raw = readRaw(LAST_AGENT_KEY)
      if (!raw) return null
      try {
        if (!isRecord(JSON.parse(raw))) return null
      } catch {
        return null
      }
      return JSON.stringify(readLastAgentState())
    },
    apply: (value) => {
      try {
        const parsed: unknown = JSON.parse(value)
        if (!isRecord(parsed) || parsed.version !== 2 || !isRecord(parsed.harnesses)) {
          return false
        }
        saveLastAgentState(parsed)
        return true
      } catch {
        return false
      }
    },
  }
}

function wordingField(): SyncField {
  return {
    key: SESSION_WORDING_KEY,
    read: () => {
      const raw = readRaw(SESSION_WORDING_KEY)
      return raw && raw.trim() ? readSessionWording().singular : null
    },
    apply: (value) => {
      if (!value.trim()) return false
      saveSessionWording(value)
      return true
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

function lastProjectField(): SyncField {
  return {
    key: LAST_PROJECT_KEY,
    read: () => {
      const raw = readRaw(LAST_PROJECT_KEY)
      return raw && raw.trim() ? raw : null
    },
    apply: (value) => {
      if (!value.trim()) return false
      saveLastProject(value)
      return true
    },
  }
}

function showEmptyProjectsField(): SyncField {
  return {
    key: SHOW_EMPTY_PROJECTS_KEY,
    read: () => {
      const raw = readRaw(SHOW_EMPTY_PROJECTS_KEY)
      return raw === 'shown' || raw === 'hidden' ? raw : null
    },
    apply: (value) => {
      if (value !== 'shown' && value !== 'hidden') return false
      saveShowEmptyProjects(value === 'shown')
      return true
    },
  }
}

function showArchivedProjectsField(): SyncField {
  return {
    key: SHOW_ARCHIVED_PROJECTS_KEY,
    read: () => {
      const raw = readRaw(SHOW_ARCHIVED_PROJECTS_KEY)
      return raw === 'shown' || raw === 'hidden' ? raw : null
    },
    apply: (value) => {
      if (value !== 'shown' && value !== 'hidden') return false
      saveShowArchivedProjects(value === 'shown')
      return true
    },
  }
}

function inboxMonitorField(overrides: SyncFieldOverrides): SyncField {
  return {
    key: MONITOR_INBOX_KEY,
    read: () => {
      const raw = readRaw(MONITOR_INBOX_KEY)
      return raw === 'on' || raw === 'off' ? raw : null
    },
    apply: (value) => {
      if (value !== 'on' && value !== 'off') return false
      const active = value === 'on'
      if (overrides.inboxMonitor) return overrides.inboxMonitor(active)
      saveInboxMonitor(active)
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
    theme: [themeModeField(overrides), customThemesField(), colorThemeField(), userProfileField()],
    preferences: [
      defaultAgentField(),
      lastAgentField(),
      wordingField(),
      costDisplayField(),
      verbosityField(),
    ],
    models: [hiddenModelsField()],
    notifications: [notificationsField()],
    project: [lastProjectField(), showEmptyProjectsField(), showArchivedProjectsField()],
    inbox: [inboxMonitorField(overrides)],
  }
}

/** Single settings that never belong to a category group. */
export function buildStandaloneSyncFields(): SyncStandaloneFields {
  return {
    orchestratorMode: orchestratorModeField(),
  }
}
