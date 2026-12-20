import { useMemo } from 'react'

import type { ClaraHarnessHost, ClaraThread } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Separator } from '@clara/ui/components/separator'
import { ThreadVcsSection } from '@/components/layout/thread-vcs-section'
import { useModels } from '@/features/catalog/use-catalog'
import type { ChatSnapshot } from '@clara/sdk'
import { isSyntheticMessage } from '@/features/chat/message-attribution'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { useThreadCost } from '@/features/cost/use-thread-cost'
import { resolveCatalogModel } from '@/features/models/model-resolution'
import {
  contextPercent,
  formatCost,
  formatCount,
  formatDateTime,
  formatDuration,
  formatTokens,
} from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import {
  HardDrivesIcon,
  TimerIcon,
  ChartBarIcon,
  CoinsIcon,
  ChatsIcon,
} from '@phosphor-icons/react'

export type ThreadHarnessInfo = {
  label: string
  kind: string
  host?: ClaraHarnessHost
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
  const harnessLabel = harness?.label || 'default'
  const harnessKind = harness?.kind || 'unknown'
  const harnessHost = harness?.host

  const latest = useMemo(() => {
    for (let index = snapshot.messages.length - 1; index >= 0; index -= 1) {
      const message = snapshot.messages[index]
      if (message.type === 'assistant' && message.tokens) return message
    }
    return undefined
  }, [snapshot.messages])

  const counts = useMemo(() => {
    const messages = contextQuery.data ?? []
    let user = 0
    let automation = 0
    let assistant = 0
    let tools = 0
    for (const message of messages) {
      if (message.type === 'user') {
        if (isSyntheticMessage(message)) automation += 1
        else user += 1
      }
      if (message.type === 'assistant') {
        assistant += 1
        tools += message.content.filter((part) => part.type === 'tool').length
      }
    }
    return { user, automation, assistant, tools, total: messages.length }
  }, [contextQuery.data])

  const tokens = snapshot.tokens ?? thread?.tokens
  const displayCost = useThreadCost(thread, snapshot)
  const contextTokens = latest
    ? latest.tokens!.input + latest.tokens!.cache.read + latest.tokens!.cache.write
    : tokens?.input
  const limit = model?.limit.context
  const percent = contextPercent(contextTokens, limit)
  const tokenStats = (
    [
      [tokens?.input, 'in'],
      [tokens?.output, 'out'],
      [tokens?.reasoning, 'rsn'],
      [tokens?.cache.read, 'cache-r'],
      [tokens?.cache.write, 'cache-w'],
    ] as const
  ).flatMap(([value, label]) => (value ? [`${formatTokens(value)} ${label}`] : []))
  const cacheHitTotal =
    (tokens?.input ?? 0) + (tokens?.cache.read ?? 0) + (tokens?.cache.write ?? 0)
  const cacheHitPercent =
    cacheHitTotal > 0
      ? Math.min(100, Math.round(((tokens?.cache.read ?? 0) / cacheHitTotal) * 100))
      : undefined

  return (
    <div className="text-xs">
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 font-medium">
          <ChartBarIcon className="size-3.5 text-muted-foreground" /> Thread info
        </div>
        <p className="truncate text-[10px] text-muted-foreground">{thread?.id ?? 'loading'}</p>
      </div>

      <Separator className="my-3" />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <ChatsIcon className="size-3.5" /> Context
          </span>
          <span className="font-mono text-[10px]">
            {formatTokens(contextTokens)} / {limit ? formatTokens(limit) : '—'}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              'h-full rounded-full bg-foreground/70 transition-all',
              percent > 85 && 'bg-destructive'
            )}
            style={{ width: `${Math.max(2, percent)}%` }}
          />
        </div>
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>{percent}% used</span>
          <span>{formatTokens(latest?.tokens?.output)} output</span>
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
        {cacheHitPercent !== undefined && (
          <>
            <div
              className="h-1.5 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Cache hit rate"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={cacheHitPercent}
            >
              <div
                className="h-full rounded-full bg-foreground/70 transition-all"
                style={{ width: `${cacheHitPercent}%` }}
              />
            </div>
            <div className="text-[10px] text-muted-foreground">{cacheHitPercent}% cache hit</div>
          </>
        )}
      </div>

      <Separator className="my-3" />

      <div className="space-y-2">
        <div className="text-muted-foreground">Messages</div>
        <div className="grid grid-cols-2 gap-1 text-[10px]">
          <span>from you</span>
          <span className="text-right font-mono">{formatCount(counts.user)}</span>
          {counts.automation > 0 && (
            <>
              <span>from automation</span>
              <span className="text-right font-mono">{formatCount(counts.automation)}</span>
            </>
          )}
          <span>from agent</span>
          <span className="text-right font-mono">{formatCount(counts.assistant)}</span>
          <span>tool calls</span>
          <span className="text-right font-mono">{formatCount(counts.tools)}</span>
          <span>total context</span>
          <span className="text-right font-mono">{formatCount(counts.total)}</span>
        </div>
      </div>

      <Separator className="my-3" />

      <div className="space-y-2 text-[10px]">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <TimerIcon className="size-3.5" /> Timing
        </div>
        <Row label="created" value={formatDateTime(thread?.time.created)} />
        <Row label="updated" value={formatDateTime(thread?.time.updated)} />
        <Row
          label="duration"
          value={
            thread
              ? formatDuration(thread.time.created, thread.time.idle ?? thread.time.updated)
              : '—'
          }
        />
      </div>

      <Separator className="my-3" />

      <div className="space-y-2">
        <div className="text-muted-foreground">Model</div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="secondary" className="text-[10px]">
            {thread?.model?.id ?? 'default'}
          </Badge>
          {thread?.model?.variant && (
            <Badge variant="outline" className="text-[10px]">
              {thread.model.variant}
            </Badge>
          )}
          <Badge variant="outline" className="text-[10px]">
            {thread?.agent ?? 'build'}
          </Badge>
        </div>
        {model && (
          <div className="grid grid-cols-2 gap-1 text-[10px] text-muted-foreground">
            <span>provider</span>
            <span className="truncate text-right font-mono">{model.providerID}</span>
            <span>context</span>
            <span className="text-right font-mono">{formatTokens(model.limit.context)}</span>
            <span>max output</span>
            <span className="text-right font-mono">{formatTokens(model.limit.output)}</span>
          </div>
        )}
      </div>

      <Separator className="my-3" />

      <ThreadVcsSection directory={thread?.location.directory} harnessID={thread?.harnessID} />

      <Separator className="my-3" />

      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <HardDrivesIcon className="size-3.5" /> Harness
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="secondary" className="text-[10px]">
            {harnessLabel}
          </Badge>
          <Badge variant="outline" className="text-[10px]">
            {harnessKind}
          </Badge>
        </div>
        {(harnessHost?.hostname ||
          harnessHost?.platform ||
          harnessHost?.arch ||
          harnessHost?.container?.runtime ||
          harnessHost?.installMethod) && (
          <div className="space-y-1 text-[10px] text-muted-foreground">
            {harnessHost?.hostname && <Row label="host" value={harnessHost.hostname} />}
            {(harnessHost?.platform || harnessHost?.arch) && (
              <Row
                label="platform"
                value={[harnessHost?.platform, harnessHost?.arch].filter(Boolean).join(' / ')}
              />
            )}
            {harnessHost?.container?.runtime && (
              <Row label="container" value={harnessHost.container.runtime} />
            )}
            {harnessHost?.installMethod && (
              <Row label="install" value={harnessHost.installMethod} />
            )}
          </div>
        )}
      </div>

      <Separator className="my-3" />

      <div className="space-y-1 text-[10px] text-muted-foreground">
        <div className="truncate">
          <span className="text-foreground/60">dir </span>
          <span className="font-mono">{thread?.location.directory ?? '—'}</span>
        </div>
        {thread?.parentID && (
          <div className="truncate">
            <span className="text-foreground/60">parent </span>
            <span className="font-mono">{thread.parentID}</span>
          </div>
        )}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  )
}
