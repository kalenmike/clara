import type { ClaraThemeCatalogEntry } from '@clara/api-contract'
import type { ThemeDefinition, ThemeParseError } from '@clara/theme'
import { Button } from '@clara/ui/components/button'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { themeLabel } from '@/features/theme/theme-gallery'
import { ThemePreview } from './theme-preview'
import { SpinnerIcon, ShieldWarningIcon } from '@phosphor-icons/react'

const PLACEHOLDER_THEME: ThemeDefinition = { name: 'Loading', light: {}, dark: {} }

export type ThemePreviewState =
  | { state: 'loading' }
  | { state: 'ready'; theme: ThemeDefinition }
  | { state: 'error'; errors: ThemeParseError[]; message?: string }

export function ThemeGalleryCard({
  entry,
  preview,
  importing,
  onImport,
}: {
  entry: ClaraThemeCatalogEntry
  preview: ThemePreviewState | undefined
  importing: boolean
  onImport: () => void
}) {
  const shadowed = !entry.selected && entry.shadowedBy !== undefined
  const unavailable = preview?.state === 'error'

  return (
    <div className="flex flex-col gap-2 rounded-popover border border-border p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Text variant="caption" weight="medium" className="truncate">
            {themeLabel(entry)}
          </Text>
          <Text variant="micro" tone="muted" className="truncate">
            {entry.product} · v{entry.version}
          </Text>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {entry.selected ? (
            <StatusBadge tone="success">selected</StatusBadge>
          ) : shadowed ? (
            <StatusBadge tone="warning">shadowed</StatusBadge>
          ) : null}
          {!entry.signed ? <StatusBadge tone="warning">unsigned</StatusBadge> : null}
          {entry.stale ? <StatusBadge tone="warning">cached</StatusBadge> : null}
        </div>
      </div>

      {preview?.state === 'ready' ? (
        <div className="grid grid-cols-2 gap-1.5">
          <ThemePreview theme={preview.theme} mode="light" />
          <ThemePreview theme={preview.theme} mode="dark" />
        </div>
      ) : preview?.state === 'error' ? (
        <Text variant="micro" tone="destructive">
          {preview.message ??
            preview.errors.map((item) => `${item.path} ${item.message}`).join('; ')}
        </Text>
      ) : (
        <div role="status" aria-label="Loading preview" className="relative">
          {/* Hidden samples hold the exact preview height at every text size. */}
          <div aria-hidden="true" className="invisible grid grid-cols-2 gap-1.5">
            <ThemePreview theme={PLACEHOLDER_THEME} mode="light" />
            <ThemePreview theme={PLACEHOLDER_THEME} mode="dark" />
          </div>
          <div className="absolute inset-0 grid grid-cols-2 gap-1.5">
            <Skeleton className="rounded-popover" />
            <Skeleton className="rounded-popover" />
          </div>
        </div>
      )}

      {shadowed && entry.shadowedBy ? (
        <Text variant="micro" className="text-amber-700 dark:text-amber-300">
          A higher-priority source ({entry.shadowedBy.registryId} v{entry.shadowedBy.version}) wins
          this theme.
        </Text>
      ) : null}
      {!entry.signed ? (
        <Text variant="micro" className="flex items-start gap-1 text-amber-700 dark:text-amber-300">
          <ShieldWarningIcon className="mt-0.5 size-3 shrink-0" />
          The hub verified this source&apos;s hash chain but not a signature.
        </Text>
      ) : null}

      <Button
        type="button"
        size="sm"
        variant={shadowed ? 'outline' : 'default'}
        onClick={onImport}
        disabled={shadowed || unavailable || importing}
      >
        {importing ? <SpinnerIcon className="size-3.5 animate-spin" /> : null}
        {importing ? 'Importing…' : shadowed ? 'Shadowed' : 'Import theme'}
      </Button>
    </div>
  )
}
