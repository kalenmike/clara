import { useState } from 'react'

import { toast } from '@clara/ui/components/sonner'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Slider } from '@clara/ui/components/slider'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import {
  ATTENTION_DESCRIPTIONS,
  ATTENTION_KINDS,
  ATTENTION_LABELS,
  type AttentionKind,
} from '@/features/notifications/attention'
import {
  readNotificationPermission,
  requestNotificationPermission,
  showTestDesktopNotification,
  type NotificationPermissionState,
} from '@/features/notifications/notifier'
import { useNotificationPermission } from '@/features/notifications/use-notification-permission'
import { useNotificationSettings } from '@/features/notifications/use-notification-settings'
import { playAttentionSound, playDoneSound } from '@/features/notifications/sounds'
import { DESK_IDLE_OPTIONS_MS, simplifiedInboxSoundPatch } from '@/features/notifications/settings'
import { soundAnchor } from '@/features/settings/search'
import { useClaraPush } from '@clara/sdk-react'
import { isDesktop } from '@/lib/runtime'
import {
  BellIcon,
  DeviceMobileIcon,
  MonitorIcon,
  PaperPlaneTiltIcon,
  SparkleIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
  BellSlashIcon,
  WarningCircleIcon,
  ClipboardTextIcon,
  EyeIcon,
  ChatCircleDotsIcon,
  PlayIcon,
} from '@phosphor-icons/react'

const KIND_ICONS: Record<AttentionKind, typeof EyeIcon> = {
  review: EyeIcon,
  question: ChatCircleDotsIcon,
  plan: ClipboardTextIcon,
  error: WarningCircleIcon,
}

export function NotificationsCard({
  isTouchDevice,
  simplified,
}: {
  isTouchDevice: boolean
  simplified: boolean
}) {
  const { settings, update } = useNotificationSettings()
  const { permission, setPermission } = useNotificationPermission()

  // Hide the desktop-only row on touch devices, but keep it reachable while a
  // previous thread has it enabled so it can still be switched off.
  const showDesktop = !isTouchDevice || settings.desktop

  const toggleInboxSounds = (enabled: boolean) => {
    update(simplified ? simplifiedInboxSoundPatch(enabled) : { sounds: enabled })
  }

  const toggleSound = (kind: AttentionKind, enabled: boolean) => {
    update({ soundKinds: { ...settings.soundKinds, [kind]: enabled } })
  }

  const toggleUiSounds = (enabled: boolean) => {
    update({ uiSounds: enabled })
    if (enabled) playDoneSound(settings.volume)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <BellIcon className="size-4" /> Notifications &amp; sounds
        </CardTitle>
        <CardDescription>
          Inbox alerts, system notifications, and sound preferences.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {showDesktop && (
          <>
            <DesktopNotificationsSetting permission={permission} setPermission={setPermission} />
            <Separator />
          </>
        )}

        {!isDesktop && (
          <>
            <PushNotificationsSetting setPermission={setPermission} />
            <Separator />
          </>
        )}

        {!isTouchDevice && (
          <>
            <HoldPhoneAlertsSetting />
            <Separator />
          </>
        )}

        <div id="setting-inbox-sounds" className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {settings.sounds ? (
              <SpeakerHighIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <BellSlashIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
            <div>
              <Text>Inbox notification sounds</Text>
              <Text variant="caption" tone="muted" className="mt-0.5">
                Play a distinct sound for each Inbox state.
              </Text>
            </div>
          </div>
          <Switch
            checked={settings.sounds}
            onCheckedChange={toggleInboxSounds}
            aria-label="Inbox notification sounds"
          />
        </div>

        {!simplified && (
          <div id="setting-sound-volume" className="flex items-center gap-3 pl-7">
            <SpeakerHighIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <Slider
              value={[Math.round(settings.volume * 100)]}
              onValueChange={([value]) => update({ volume: value / 100 })}
              disabled={!settings.sounds && !settings.uiSounds}
              aria-label="Sound volume"
            />
            <Text
              as="span"
              variant="caption"
              tone="muted"
              className="w-9 shrink-0 text-right tabular-nums"
            >
              {Math.round(settings.volume * 100)}%
            </Text>
          </div>
        )}

        {!simplified && (
          <div className="space-y-1 rounded-popover border p-2">
            {ATTENTION_KINDS.map((kind) => {
              const Icon = KIND_ICONS[kind]
              return (
                <div
                  key={kind}
                  id={soundAnchor(kind)}
                  className="flex items-center gap-3 rounded-control px-2 py-2"
                >
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <Text variant="caption" weight="medium">
                      {ATTENTION_LABELS[kind]}
                    </Text>
                    <Text variant="caption" tone="muted" className="truncate">
                      {ATTENTION_DESCRIPTIONS[kind]}
                    </Text>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="max-md:size-11"
                    onClick={() => playAttentionSound(kind, settings.volume, true)}
                    aria-label={`Preview the ${ATTENTION_LABELS[kind]} sound`}
                    title="Preview"
                  >
                    <PlayIcon className="size-3 max-md:size-5" />
                  </Button>
                  <Switch
                    size="sm"
                    checked={settings.soundKinds[kind]}
                    onCheckedChange={(checked) => toggleSound(kind, checked)}
                    disabled={!settings.sounds}
                    aria-label={`${ATTENTION_LABELS[kind]} sound`}
                  />
                </div>
              )
            })}
          </div>
        )}

        <Separator />

        <div id="setting-ui-sounds" className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {settings.uiSounds ? (
              <SparkleIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <SpeakerSlashIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
            <div>
              <Text>UI sounds</Text>
              <Text variant="caption" tone="muted" className="mt-0.5">
                Play a chime for UI actions, like marking a thread Done or starting work.
              </Text>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="max-md:size-11"
              onClick={() => playDoneSound(settings.volume)}
              aria-label="Preview the UI sound"
              title="Preview"
            >
              <PlayIcon className="size-3 max-md:size-5" />
            </Button>
            <Switch
              checked={settings.uiSounds}
              onCheckedChange={toggleUiSounds}
              aria-label="UI sounds"
            />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function DesktopNotificationsSetting({
  permission,
  setPermission,
}: {
  permission: NotificationPermissionState
  setPermission: (permission: NotificationPermissionState) => void
}) {
  const { settings, update } = useNotificationSettings()
  const [testing, setTesting] = useState(false)

  const supported = permission !== 'unsupported'
  const desktopEnabled = permission === 'granted' && settings.desktop

  const sendTest = async () => {
    setTesting(true)
    try {
      const sent = await showTestDesktopNotification()
      if (sent) {
        toast.success('Test notification sent')
      } else {
        toast.error('Could not send a test notification', {
          description: 'Allow notifications for Clara in your browser and system settings.',
        })
      }
    } finally {
      setTesting(false)
    }
  }

  const toggleDesktop = async (enabled: boolean) => {
    if (!enabled) {
      update({ desktop: false })
      return
    }
    if (permission === 'granted') {
      update({ desktop: true })
      return
    }
    if (permission === 'denied') return

    const next = await requestNotificationPermission()
    setPermission(next)
    if (next === 'granted') update({ desktop: true })
  }

  const description =
    permission === 'unsupported'
      ? 'This browser cannot show system notifications here.'
      : permission === 'denied'
        ? 'Blocked by the browser. Allow notifications for this site in browser settings.'
        : permission === 'default'
          ? 'Turn this on to ask the browser for permission.'
          : `Show a system notification when a thread needs you.`

  return (
    <>
      <div id="setting-desktop-notifications" className="flex items-start justify-between gap-4">
        <MonitorIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="-ml-1 min-w-0 flex-1">
          <Text>Desktop notifications</Text>
          <Text variant="caption" tone="muted" className="mt-0.5">
            {description}
          </Text>
        </div>
        <Switch
          checked={desktopEnabled}
          onCheckedChange={(checked) => void toggleDesktop(checked)}
          disabled={!supported || permission === 'denied'}
          aria-label="Desktop notifications"
        />
      </div>

      {desktopEnabled && (
        <div className="pl-7">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void sendTest()}
            disabled={testing}
          >
            <PaperPlaneTiltIcon className="size-3.5" /> Send test
          </Button>
        </div>
      )}

      {permission === 'unsupported' && (
        <Text variant="caption" tone="muted">
          System notifications need a secure browser context.
        </Text>
      )}
    </>
  )
}

function PushNotificationsSetting({
  setPermission,
}: {
  setPermission: (permission: NotificationPermissionState) => void
}) {
  const push = useClaraPush()

  const togglePush = async (enabled: boolean) => {
    if (enabled) await push.enable()
    else await push.disable()
    setPermission(readNotificationPermission())
  }

  return (
    <>
      <div id="setting-push-notifications" className="flex items-start justify-between gap-4">
        <PaperPlaneTiltIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="-ml-1 min-w-0 flex-1">
          <Text>Push notifications</Text>
          <Text variant="caption" tone="muted" className="mt-0.5">
            {push.reason ?? 'Receive alerts when Clara is closed or in the background.'}
          </Text>
          {push.error && (
            <Text variant="caption" tone="destructive" className="mt-1">
              {push.error}
            </Text>
          )}
        </div>
        <Switch
          checked={push.enabled}
          onCheckedChange={(checked) => void togglePush(checked)}
          disabled={!push.available || push.busy || (push.isIosDevice && !push.isInstalled)}
          aria-label="Push notifications"
        />
      </div>

      {push.enabled && (
        <div className="flex flex-wrap items-center gap-2 pl-7">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void push.test()}
            disabled={push.busy}
          >
            <PaperPlaneTiltIcon className="size-3.5" /> Send test
          </Button>
          {push.count !== null && (
            <Text as="span" variant="caption" tone="muted">
              {push.count} {push.count === 1 ? 'device' : 'devices'} registered
            </Text>
          )}
        </div>
      )}
    </>
  )
}

function HoldPhoneAlertsSetting() {
  const { settings, update } = useNotificationSettings()

  return (
    <div id="setting-hold-phone-alerts" className="flex items-start justify-between gap-4">
      <DeviceMobileIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="-ml-1 min-w-0 flex-1">
        <Text>Hold phone alerts</Text>
        <Text variant="caption" tone="muted" className="mt-0.5">
          Stop mobile pushes while this window is visible and you have been active.
        </Text>
      </div>
      <Select
        value={String(settings.deskIdleMs)}
        onValueChange={(value) => update({ deskIdleMs: Number(value) })}
      >
        <SelectTrigger
          size="sm"
          className="w-[104px] shrink-0"
          aria-label="Hold phone alerts after inactivity"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DESK_IDLE_OPTIONS_MS.map((ms) => (
            <SelectItem key={ms} value={String(ms)}>
              {ms / 60_000} min
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
