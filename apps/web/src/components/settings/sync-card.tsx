import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { SYNC_CATEGORIES, SYNC_CATEGORY_INFO, type SyncCategory } from '@/features/sync/categories'
import {
  SYNC_STANDALONE,
  SYNC_STANDALONE_INFO,
  type SyncStandalone,
} from '@/features/sync/standalone'
import { syncAnchor } from '@/features/settings/search'
import { useSettingsSync } from '@/providers/settings-sync-provider'
import {
  ArrowsClockwiseIcon,
  BellIcon,
  CloudIcon,
  CpuIcon,
  FolderSimpleIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  SpinnerIcon,
  TreeStructureIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'

const CATEGORY_ICONS: Record<SyncCategory, PhosphorIcon> = {
  theme: PaletteIcon,
  preferences: SlidersHorizontalIcon,
  models: CpuIcon,
  notifications: BellIcon,
  spaces: FolderSimpleIcon,
}

const STANDALONE_ICONS: Record<SyncStandalone, PhosphorIcon> = {
  orchestratorMode: TreeStructureIcon,
}

type PendingChoice =
  { kind: 'category'; id: SyncCategory } | { kind: 'standalone'; id: SyncStandalone } | null

export function SyncCard() {
  const {
    available,
    enabled,
    standaloneEnabled,
    intervalMs,
    reason,
    status,
    syncNow,
    toggle,
    toggleStandalone,
  } = useSettingsSync()
  const [pending, setPending] = useState<PendingChoice>(null)
  const hasEnabled =
    SYNC_CATEGORIES.some((category) => enabled[category]) ||
    SYNC_STANDALONE.some((standalone) => standaloneEnabled[standalone])

  const chooseCategory = async (category: SyncCategory) => {
    setPending({ kind: 'category', id: category })
    try {
      await toggle(category)
    } finally {
      setPending(null)
    }
  }

  const chooseStandalone = async (standalone: SyncStandalone) => {
    setPending({ kind: 'standalone', id: standalone })
    try {
      await toggleStandalone(standalone)
    } finally {
      setPending(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <CloudIcon className="size-4" /> Settings sync
        </CardTitle>
        <CardDescription>
          Choose what this device shares with your other paired devices. The hub stores the values,
          and its copy wins when devices disagree.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {reason && (
          <Text
            variant="caption"
            className="rounded-popover border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
          >
            {reason}
          </Text>
        )}

        <div className="space-y-1 rounded-popover border p-2">
          {SYNC_CATEGORY_INFO.map((info) => {
            const checked = enabled[info.id]
            const Icon = CATEGORY_ICONS[info.id]
            return (
              <div
                key={info.id}
                id={syncAnchor(info.id)}
                className="flex items-start gap-3 rounded-control px-2 py-2.5"
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <Text>{info.label}</Text>
                  <Text variant="caption" tone="muted" className="mt-0.5">
                    {info.description}
                  </Text>
                </div>
                <Switch
                  checked={checked}
                  onCheckedChange={() => void chooseCategory(info.id)}
                  disabled={pending !== null || (!available && !checked)}
                  aria-label={`Sync ${info.label}`}
                />
              </div>
            )
          })}
        </div>

        <div className="space-y-1 rounded-popover border border-dashed p-2">
          <div className="px-2 py-2.5">
            <Text as="div" variant="caption" weight="medium" tone="muted" overline>
              Single setting
            </Text>
            <Text variant="caption" tone="muted" className="mt-1">
              Shared on its own, outside the groups above.
            </Text>
          </div>
          {SYNC_STANDALONE_INFO.map((info) => {
            const checked = standaloneEnabled[info.id]
            const Icon = STANDALONE_ICONS[info.id]
            return (
              <div
                key={info.id}
                id={syncAnchor(info.id)}
                className="flex items-start gap-3 rounded-control px-2 py-2.5"
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <Text>{info.label}</Text>
                  <Text variant="caption" tone="muted" className="mt-0.5">
                    {info.description}
                  </Text>
                </div>
                <Switch
                  checked={checked}
                  onCheckedChange={() => void chooseStandalone(info.id)}
                  disabled={pending !== null || (!available && !checked)}
                  aria-label={`Sync ${info.label} on its own`}
                />
              </div>
            )
          })}
        </div>

        <Separator />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Text as="div" variant="caption" tone="muted" className="min-w-0">
            <div className="flex items-center gap-1.5">
              {status.syncing && <SpinnerIcon className="size-3.5 animate-spin" />}
              <span>{statusText(status.syncing, status.lastSyncedAt)}</span>
            </div>
            <Text variant="inherit" className="mt-0.5">
              Checks every {intervalLabel(intervalMs)}. The cadence is set in the hub panel.
            </Text>
          </Text>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void syncNow()}
            disabled={!available || status.syncing || !hasEnabled}
          >
            {status.syncing ? (
              <SpinnerIcon className="size-4 animate-spin" />
            ) : (
              <ArrowsClockwiseIcon className="size-4" />
            )}
            Sync now
          </Button>
        </div>

        {status.error && (
          <Text variant="caption" tone="destructive">
            {status.error}
          </Text>
        )}

        <Text variant="caption" tone="muted">
          Each device chooses its own categories and single-setting shares. Turning one off stops
          syncing it here but leaves the value the hub already stored.
        </Text>
      </CardContent>
    </Card>
  )
}

function statusText(syncing: boolean, lastSyncedAt: number | null): string {
  if (syncing) return 'Syncing…'
  if (lastSyncedAt === null) return 'Not synced yet'
  const seconds = Math.max(0, Math.round((Date.now() - lastSyncedAt) / 1_000))
  if (seconds < 10) return 'Synced just now'
  if (seconds < 60) return `Synced ${seconds}s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `Synced ${minutes}m ago`
  return `Synced ${Math.round(minutes / 60)}h ago`
}

function intervalLabel(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1_000)} seconds`
  const minutes = Math.round(ms / 60_000)
  return minutes === 1 ? 'minute' : `${minutes} minutes`
}
