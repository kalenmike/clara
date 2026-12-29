import type {
  ClaraHarnessHost,
  ClaraHarnessTransport,
  ClaraThread,
  ClaraTokenUsage,
} from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { harnessKindLabel } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { ArrowsInLineVerticalIcon } from '@phosphor-icons/react'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { ThreadActivitySection } from '@/components/layout/thread-activity-section'
import { ThreadDetailsSection } from '@/components/layout/thread-details-section'
import {
  InfoHeading,
  InfoSection,
  UsageBar,
  type InfoFact,
} from '@/components/layout/thread-info-parts'
import { useProviders } from '@/features/catalog/use-catalog'
import { useCompactThread } from '@/features/chat/use-chat'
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
  onOpenRecords,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  harness?: ThreadHarnessInfo
  onOpenRecords?: () => void
}) {
  const contextQuery = useThreadContext(thread?.id ?? '', Boolean(thread))

  return (
    <Text
      as="div"
      size="tiny"
      className="space-y-2.5 [&>*+*]:border-t [&>*+*]:border-border/60 [&>*+*]:pt-2.5"
    >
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
      {thread && <ThreadDetailsSection thread={thread} onOpenRecords={onOpenRecords} />}
    </Text>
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
    <Text
      size="inherit"
      tone="muted"
      className="truncate"
      title={[provider, name, model?.variant].filter(Boolean).join(' · ')}
    >
      {provider && `${provider} · `}
      <Text as="span" size="sm" weight="semibold" tone="inherit" className="text-foreground">
        {name}
      </Text>
      {model?.variant && ` · ${model.variant}`}
    </Text>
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
    <InfoSection
      label="Context details"
      facts={facts}
      action={
        thread && (
          <CompactButton
            key={thread.id}
            threadID={thread.id}
            busy={snapshot.status.type !== 'idle'}
          />
        )
      }
      className="space-y-1.5"
    >
      <InfoHeading
        label="Context"
        detail={`${formatTokens(used)} / ${limit ? formatTokens(limit) : '—'}`}
        value={percent === undefined ? '—' : `${percent}%`}
      />
      {percent !== undefined && <UsageBar label="Context usage" percent={percent} />}
    </InfoSection>
  )
}

function CompactButton({ threadID, busy }: { threadID: string; busy: boolean }) {
  const compact = useCompactThread(threadID)

  return (
    <Button
      variant="outline"
      size="xs"
      onClick={() => compact.mutate()}
      disabled={busy || compact.isPending}
      className="mt-2 w-full text-[11px] max-md:h-11 max-md:text-xs"
    >
      <ArrowsInLineVerticalIcon aria-hidden /> Compact context
    </Button>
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
        note={
          cost.status === 'estimated'
            ? thread?.estimatedCost !== undefined
              ? 'Estimated by the harness'
              : 'Estimated from model prices'
            : undefined
        }
        className="space-y-1"
      >
        <InfoHeading
          label="Cost"
          value={
            cost.status === 'unavailable'
              ? 'Unavailable'
              : formatCost(cost.value, { estimated: cost.status === 'estimated' })
          }
        />
        {summary && (
          <Text size="inherit" tone="muted" className="truncate tabular-nums">
            {summary}
          </Text>
        )}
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
