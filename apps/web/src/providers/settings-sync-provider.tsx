/* eslint-disable react-refresh/only-export-components */
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTheme } from 'next-themes'
import {
  ClaraSettingsSyncProvider,
  useClaraSettingsSync,
  type ClaraSettingsSyncContextValue,
} from '@clara/sdk-react'
import { SYNC_CATEGORIES, type SyncCategory } from '@/features/sync/categories'
import { buildStandaloneSyncFields, buildSyncFields } from '@/features/sync/fields'
import {
  readSyncPreferences,
  saveSyncPreferences,
  subscribeSyncPreferences,
} from '@/features/sync/preferences'
import { SYNC_STANDALONE, type SyncStandalone } from '@/features/sync/standalone'
import { useInboxMonitor } from '@/features/sessions/inbox-monitor'
import { THEME_KEY, isThemeMode } from '@/lib/storage'
import { subscribeSettingChanged } from '@/lib/setting-events'

export type SettingsSyncContextValue = Omit<
  ClaraSettingsSyncContextValue,
  'enabled' | 'standaloneEnabled' | 'toggle' | 'toggleStandalone'
> & {
  enabled: Record<SyncCategory, boolean>
  standaloneEnabled: Record<SyncStandalone, boolean>
  toggle: (category: SyncCategory) => Promise<void>
  toggleStandalone: (standalone: SyncStandalone) => Promise<void>
}

/**
 * Supplies the web surface's setting fields and preference store to the
 * generic SDK sync engine. The engine, status, and transport stay in the SDK.
 */
export function SettingsSyncProvider({ children }: { children: ReactNode }) {
  const { setTheme, theme } = useTheme()
  const { setActive } = useInboxMonitor()

  // next-themes rebuilds setTheme when the selected mode changes. Keep the
  // field callback stable so a theme change does not recreate the sync engine.
  const setThemeRef = useRef(setTheme)
  setThemeRef.current = setTheme
  const appliedThemeRef = useRef<string | null>(null)
  const applyThemeMode = useCallback((value: string) => {
    if (!isThemeMode(value)) return false
    appliedThemeRef.current = value
    setThemeRef.current(value)
    return true
  }, [])

  const applyInboxMonitor = useCallback(
    (active: boolean) => {
      setActive(active)
      return true
    },
    [setActive]
  )

  const fields = useMemo(
    () => buildSyncFields({ themeMode: applyThemeMode, inboxMonitor: applyInboxMonitor }),
    [applyInboxMonitor, applyThemeMode]
  )
  const standaloneFields = useMemo(() => buildStandaloneSyncFields(), [])

  return (
    <ClaraSettingsSyncProvider
      categories={SYNC_CATEGORIES}
      standalone={SYNC_STANDALONE}
      fields={fields}
      standaloneFields={standaloneFields}
      preferences={{
        read: readSyncPreferences,
        write: saveSyncPreferences,
        subscribe: subscribeSyncPreferences,
      }}
      subscribeLocalChanges={subscribeSettingChanged}
    >
      <ThemeSyncBridge theme={theme} appliedThemeRef={appliedThemeRef} />
      {children}
    </ClaraSettingsSyncProvider>
  )
}

/**
 * next-themes writes its own key, so the sync engine learns about mode changes
 * from the resolved React value rather than the save bus. Skip the render
 * caused by applying the server's value, or it would echo back.
 */
function ThemeSyncBridge({
  theme,
  appliedThemeRef,
}: {
  theme: string | undefined
  appliedThemeRef: { current: string | null }
}) {
  const { notifyLocalChange } = useClaraSettingsSync()
  const previousTheme = useRef(theme)
  useEffect(() => {
    if (previousTheme.current === theme) return
    previousTheme.current = theme
    if (theme && appliedThemeRef.current === theme) {
      appliedThemeRef.current = null
      return
    }
    appliedThemeRef.current = null
    notifyLocalChange(THEME_KEY)
  }, [appliedThemeRef, notifyLocalChange, theme])
  return null
}

export function useSettingsSync(): SettingsSyncContextValue {
  return useClaraSettingsSync() as unknown as SettingsSyncContextValue
}
