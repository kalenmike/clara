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
import { InfoHeading, InfoSection, type InfoFact } from '@/components/layout/thread-info-parts'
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
 * leads with one emphasized value; rarely needed facts open in a tip.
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
  const facts = present([
    ['Version', harness?.version],
    ['Install method', host?.installMethod],
    ['Connection', harness?.transport],
  ])

  return (
    <InfoSection
      label="Harness details"
      facts={facts}
      className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
    >
      <HarnessIcon kind={harness?.kind} className="size-3" />
      <span className="min-w-0 truncate">{label}</span>
      {hostName && (
        <>
          <span aria-hidden="true" className="h-3 w-px shrink-0 bg-border" />
          <span className="min-w-0 truncate">{hostName}</span>
        </>
      )}
    </InfoSection>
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

  const facts = present([
    ['Used', used === undefined ? undefined : formatTokens(used)],
    ['Limit', limit ? formatTokens(limit) : undefined],
    ['Max output', maxOutput ? formatTokens(maxOutput) : undefined],
  ])

  return (
    <div>
      <InfoSection label="Context details" facts={facts} className="space-y-1.5">
        <InfoHeading
          label="Context"
          detail={`${formatTokens(used)} / ${limit ? formatTokens(limit) : '—'}`}
          value={percent === undefined ? '—' : `${percent}%`}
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
      </InfoSection>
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
  const tokens = snapshot.tokens ?? thread?.tokens
  const summary = tokenSummary(tokens)

  return (
    <div>
      <InfoSection
        label="Cost details"
        facts={tokenFacts(tokens)}
        note={cost.estimated ? 'Estimated from model prices' : undefined}
        className="space-y-1"
      >
        <InfoHeading label="Cost" value={formatCost(cost.value, { estimated: cost.estimated })} />
        {summary && <p className="truncate text-muted-foreground tabular-nums">{summary}</p>}
      </InfoSection>
    </div>
  )
}

/** All tokens, then how much of the prompt came from the cache. */
function tokenSummary(tokens: ClaraTokenUsage | undefined): string | undefined {
  if (!tokens) return undefined
  const { input, output, reasoning, cache } = tokens
  const prompt = input + cache.read + cache.write
  const total = prompt + output + reasoning
  if (!total) return undefined
  const parts = [`${formatTokens(total)} tokens`]
  if (cache.read) parts.push(`${Math.round((cache.read / prompt) * 100)}% cache hit`)
  return parts.join(' · ')
}

function tokenFacts(tokens: ClaraTokenUsage | undefined): InfoFact[] {
  if (!tokens) return []
  const { input, output, reasoning, cache } = tokens
  const count = (value: number) => (value ? formatTokens(value) : undefined)
  return present([
    ['Input', count(input)],
    ['Output', count(output)],
    ['Reasoning', count(reasoning)],
    ['Cache read', count(cache.read)],
    ['Cache write', count(cache.write)],
  ])
}

/** Keep the facts the harness reported. */
function present(facts: [label: string, value: string | undefined][]): InfoFact[] {
  return facts.flatMap(([label, value]) => (value ? [{ label, value }] : []))
}
