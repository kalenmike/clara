import type { ReactNode } from 'react'
import { ClaraPushProvider } from '@clara/sdk-react'
import { InboxMonitorProvider } from '@/features/sessions/inbox-monitor'
import {
  readNotificationPermission,
  requestNotificationPermission,
} from '@/features/notifications/notifier'
import { readDeviceClass } from '@/features/notifications/presence'
import { useNotificationSettings } from '@/features/notifications/use-notification-settings'
import { useOrchestratorMode } from '@/features/orchestration/use-orchestrator-mode'
import { NotificationProvider } from '@/providers/notification-provider'
import { SettingsSyncProvider } from '@/providers/settings-sync-provider'

/**
 * The providers every connected surface needs. The chat shell mounts them
 * around its sidebar layout, and the full-window routes mount the same stack so
 * settings sync, push reconciliation, notifications, and Inbox monitoring keep
 * running while the project sidebar is not on screen.
 */
export function ConnectedProviders({ children }: { children: ReactNode }) {
  return (
    <InboxMonitorProvider>
      <SettingsSyncProvider>
        <PushBindings>
          <NotificationProvider>{children}</NotificationProvider>
        </PushBindings>
      </SettingsSyncProvider>
    </InboxMonitorProvider>
  )
}

/** Supplies the web surface's push preference and permission handlers. */
function PushBindings({ children }: { children: ReactNode }) {
  const { settings, update } = useNotificationSettings()
  const { optedIn } = useOrchestratorMode()

  return (
    <ClaraPushProvider
      enabled={settings.push}
      onEnabledChange={(enabled) => update({ push: enabled })}
      orchestrationOptIn={optedIn}
      deviceClass={readDeviceClass()}
      permission={{
        read: readNotificationPermission,
        request: requestNotificationPermission,
      }}
    >
      {children}
    </ClaraPushProvider>
  )
}
