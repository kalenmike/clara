import { useMemo } from 'react'

import type { ClaraHarnessHost, ClaraHarnessTransport, ClaraThread } from '@clara/api-contract'
import { harnessKindLabel } from '@clara/shared-types'
import { Separator } from '@clara/ui/components/separator'
import { ThreadActivitySection } from '@/components/layout/thread-activity-section'
import { useModels } from '@/features/catalog/use-catalog'
import type { ChatSnapshot } from '@clara/sdk'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { useThreadCost } from '@/features/cost/use-thread-cost'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import {
  contextPercent,
  formatCost,
  formatDateTime,
  formatRelativeTime,
  formatTokens,
} from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { HardDrivesIcon, CoinsIcon, ChatsIcon, InfoIcon } from '@phosphor-icons/react'

export type ThreadHarnessInfo = {
  kind?: string
  version?: string
  host?: ClaraHarnessHost
  transport?: ClaraHarnessTransport
}

export function ThreadInfoPanel({
  thread,
  snapshot,
  harness,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  harness?: ThreadHarnessInfo
}) {
  const contextQuery = useThreadContext(thread?.id ?? '', Boolean(thread))
  const modelsQuery = useModels(thread?.harnessID)
  const model = resolveCatalogModel(modelsQuery.data, thread?.model)
  const harnessLabel = harnessKindLabel(harness?.kind) || 'unknown'
  const harnessHeader = harness?.version ? `${harnessLabel} · ${harness.version}` : harnessLabel
  const harnessHost = harness?.host
  const hostName =
    harnessHost?.hostname?.trim() || (harnessHost?.container ? 'container' : undefined)
  const hostPart = hostName
    ? harnessHost?.installMethod
      ? `${hostName} (${harnessHost.installMethod})`
      : hostName
    : undefined
  const harnessDetail = [hostPart, harness?.transport].filter(Boolean).join(' · ')

  const latest = useMemo(() => {
    for (let index = snapshot.messages.length - 1; index >= 0; index -= 1) {
      const message = snapshot.messages[index]
      if (message.type === 'assistant' && message.tokens) return message
    }
    return undefined
  }, [snapshot.messages])

  const tokens = snapshot.tokens ?? thread?.tokens
  const displayCost = useThreadCost(thread, snapshot)
  const contextTokens = latest
    ? latest.tokens!.input + latest.tokens!.cache.read + latest.tokens!.cache.write
    : tokens?.input
  const limit = model?.limit.context
  const maxOutput = model?.limit.output
  const percent = contextPercent(contextTokens, limit)
  const modelProvider = thread?.model?.providerID ?? model?.providerID
  const modelID = thread?.model?.id ?? 'default'
  const modelVariation = thread?.model?.variant ?? 'default'
  const modelLine = [modelProvider ?? '—', modelID, modelVariation].join(' · ')
  const tokenStats = (
    [
      [tokens?.input, 'in'],
      [tokens?.output, 'out'],
      [tokens?.reasoning, 'rsn'],
    ] as const
  ).flatMap(([value, label]) => (value ? [`${formatTokens(value)} ${label}`] : []))
  const cacheHitTotal =
    (tokens?.input ?? 0) + (tokens?.cache.read ?? 0) + (tokens?.cache.write ?? 0)
  const cacheHitPercent =
    cacheHitTotal > 0
      ? Math.min(100, Math.round(((tokens?.cache.read ?? 0) / cacheHitTotal) * 100))
      : undefined
  const cacheStats = [
    ...(cacheHitPercent !== undefined ? [`${cacheHitPercent}% cache hit`] : []),
    ...(tokens?.cache.read ? [`${formatTokens(tokens.cache.read)} cache-r`] : []),
    ...(tokens?.cache.write ? [`${formatTokens(tokens.cache.write)} cache-w`] : []),
  ]

  return (
    <div className="text-xs">
      <div className="space-y-2">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <HardDrivesIcon className="size-3.5 shrink-0" />
            <span className="truncate" title={harnessHeader}>
              {harnessHeader}
            </span>
          </div>
          {harnessDetail && (
            <p className="truncate text-[10px] text-muted-foreground" title={harnessDetail}>
              {harnessDetail}
            </p>
          )}
          <p className="truncate font-mono text-[10px] text-muted-foreground" title={modelLine}>
            {modelLine}
          </p>
        </div>

        <Separator className="my-3" />

        <ThreadActivitySection
          messages={contextQuery.data ?? []}
          running={snapshot.status.type !== 'idle'}
        />

        <Separator className="my-3" />

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <ChatsIcon className="size-3.5" /> Context
            </span>
            <span className="font-mono text-[10px]">{percent}% used</span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Context usage"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className={cn(
                'h-full rounded-full bg-foreground/70 transition-all',
                percent > 85 && 'bg-destructive'
              )}
              style={{ width: `${Math.max(2, percent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
            <span className="truncate">{maxOutput ? formatTokens(maxOutput) : '—'} max output</span>
            <span className="shrink-0">
              {formatTokens(contextTokens)} / {limit ? formatTokens(limit) : '—'}
            </span>
          </div>
        </div>

        <Separator className="my-3" />

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <CoinsIcon className="size-3.5" /> Cost
              {displayCost.estimated && (
                <span className="rounded bg-muted px-1 text-[9px] uppercase">est.</span>
              )}
            </span>
            <span
              className="font-mono"
              title={displayCost.estimated ? 'Estimated from model prices' : undefined}
            >
              {formatCost(displayCost.value, { estimated: displayCost.estimated })}
            </span>
          </div>
          {tokenStats.length > 0 && (
            <div
              className="truncate font-mono text-[10px] text-muted-foreground"
              title={tokenStats.join(' · ')}
            >
              {tokenStats.join(' · ')}
            </div>
          )}
          {cacheStats.length > 0 && (
            <div
              className="truncate font-mono text-[10px] text-muted-foreground"
              title={cacheStats.join(' · ')}
            >
              {cacheStats.join(' · ')}
            </div>
          )}
        </div>

        <Separator className="my-3" />

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <InfoIcon className="size-3.5" /> Metadata
          </div>
          <MetadataRow label="Thread ID" value={thread?.id} mono />
          <MetadataRow label="Directory" value={thread?.location.directory} mono />
          <MetadataRow label="Harness ID" value={thread?.harnessID} mono />
          {thread?.parentID && <MetadataRow label="Parent" value={thread.parentID} mono />}
          <p className="flex flex-wrap items-center gap-x-1 pt-1 text-[10px] text-muted-foreground">
            <span>
              created{' '}
              <span title={formatDateTime(thread?.time.created)} className="text-foreground/80">
                {formatRelativeTime(thread?.time.created)}
              </span>
            </span>
            <span>·</span>
            <span>
              updated{' '}
              <span title={formatDateTime(thread?.time.updated)} className="text-foreground/80">
                {formatRelativeTime(thread?.time.updated)}
              </span>
            </span>
          </p>
        </div>
      </div>
    </div>
  )
}

function MetadataRow({
  label,
  value,
  mono,
}: {
  label: string
  value: string | undefined
  mono?: boolean
}) {
  const text = value?.trim() || '—'
  return (
    <div className="flex items-baseline justify-between gap-2 text-[10px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span
        className={cn('min-w-0 truncate text-foreground/80', mono && 'font-mono')}
        title={value}
      >
        {text}
      </span>
    </div>
  )
}
