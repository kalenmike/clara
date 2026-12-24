import type {
  ClaraHarnessHost,
  ClaraHarnessTransport,
  ClaraThread,
  ClaraTokenUsage,
} from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { harnessKindLabel } from '@clara/shared-types'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { ThreadActivitySection } from '@/components/layout/thread-activity-section'
import { ThreadDetailsSection } from '@/components/layout/thread-details-section'
import { InfoHeading, InfoRow } from '@/components/layout/thread-info-parts'
import { useProviders } from '@/features/catalog/use-catalog'
import { useContextUsage } from '@/features/chat/use-context-usage'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { useThreadCost } from '@/features/cost/use-thread-cost'
import { providerDisplayName } from '@/features/models/visibility'
import { formatCost, formatTokens } from '@/lib/format'

export type ThreadHarnessInfo = {
  kind?: string
  version?: string
  host?: ClaraHarnessHost
  transport?: ClaraHarnessTransport
}

/**
 * What the thread runs on, then its context, cost, and activity. Each section
 * leads with one emphasized value; rarely needed facts sit in tooltips.
 */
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

  return (
    <div className="space-y-2.5 text-[11px] [&>*+*]:border-t [&>*+*]:border-border/60 [&>*+*]:pt-2.5">
      <div className="space-y-1">
        <ModelLine thread={thread} />
        <HarnessLine harness={harness} />
      </div>
      <ContextSection thread={thread} snapshot={snapshot} />
      <CostSection thread={thread} snapshot={snapshot} />
      <ThreadActivitySection
        messages={contextQuery.data ?? []}
        running={snapshot.status.type !== 'idle'}
      />
      {thread && <ThreadDetailsSection thread={thread} />}
    </div>
  )
}

function ModelLine({ thread }: { thread: ClaraThread | undefined }) {
  const providers = useProviders(thread?.harnessID)
  const model = thread?.model
  const provider =
    model &&
    providerDisplayName(
      model.providerID,
      providers.data?.find((item) => item.id === model.providerID)?.name
    )
  const name = model?.id ?? 'Default model'

  return (
    <p
      className="truncate text-muted-foreground"
      title={[provider, name, model?.variant].filter(Boolean).join(' · ')}
    >
      {provider && `${provider} · `}
      <span className="text-sm font-semibold text-foreground">{name}</span>
      {model?.variant && ` · ${model.variant}`}
    </p>
  )
}

function HarnessLine({ harness }: { harness: ThreadHarnessInfo | undefined }) {
  const label = harnessKindLabel(harness?.kind) || 'Unknown harness'
  const host = harness?.host
  const hostName = host?.hostname?.trim() || (host?.container ? 'container' : undefined)
  const title = [
    harness?.version ? `${label} ${harness.version}` : label,
    hostName && `Host: ${hostName}`,
    host?.installMethod && `Install: ${host.installMethod}`,
    harness?.transport && `Connection: ${harness.transport}`,
  ]
    .filter(Boolean)
    .join('\n')

  return (
    <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title={title}>
      <HarnessIcon kind={harness?.kind} className="size-3" />
      <span className="min-w-0 truncate">{label}</span>
      {hostName && (
        <>
          <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border" />
          <span className="min-w-0 truncate">{hostName}</span>
        </>
      )}
    </div>
  )
}

function ContextSection({
  thread,
  snapshot,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
}) {
  const { used, limit, maxOutput, percent } = useContextUsage(thread, snapshot)

  return (
    <div className="space-y-1.5">
      <InfoHeading
        label="Context"
        detail={`${formatTokens(used)} / ${limit ? formatTokens(limit) : '—'}`}
        value={percent === undefined ? '—' : `${percent}%`}
        title={maxOutput ? `Max output: ${formatTokens(maxOutput)} tokens` : undefined}
      />
      {percent !== undefined && (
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
            style={{ width: `${percent > 0 ? Math.max(2, percent) : 0}%` }}
          />
        </div>
      )}
    </div>
  )
}

function CostSection({
  thread,
  snapshot,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
}) {
  const cost = useThreadCost(thread, snapshot)
  const rows = tokenRows(snapshot.tokens ?? thread?.tokens)

  return (
    <div className="space-y-1.5">
      <InfoHeading
        label="Cost"
        value={formatCost(cost.value, { estimated: cost.estimated })}
        title={cost.estimated ? 'Estimated from model prices' : undefined}
      />
      {rows.length > 0 && (
        <div className="space-y-1">
          {rows.map((row) => (
            <InfoRow key={row.label} {...row} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Non-zero token totals. The hit rate compares cache reads with all prompt tokens. */
function tokenRows(
  tokens: ClaraTokenUsage | undefined
): { label: string; detail?: string; value: string }[] {
  if (!tokens) return []
  const { input, output, reasoning, cache } = tokens
  const hitRate = Math.round((cache.read / Math.max(1, input + cache.read + cache.write)) * 100)
  return [
    { label: 'Input', count: input },
    { label: 'Output', count: output },
    { label: 'Reasoning', count: reasoning },
    { label: 'Cache read', count: cache.read, detail: `${hitRate}% hit` },
    { label: 'Cache write', count: cache.write },
  ].flatMap(({ count, ...row }) => (count ? [{ ...row, value: formatTokens(count) }] : []))
}
