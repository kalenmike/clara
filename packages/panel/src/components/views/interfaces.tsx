import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { usePeek } from '../../lib/peek-context.tsx'
import { INTERFACE_KINDS, interfaceStatusFor } from '../../lib/interfaces.ts'
import { useInterfaces } from '../../lib/use-interfaces.ts'
import { ListSkeleton } from '../list-skeleton.tsx'
import { InterfaceCard } from '../interface-card.tsx'
import { View } from '../shell/view.tsx'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { Notice } from '@clara/ui/patterns/notice'
import { InlineCode, Text } from '@clara/ui/components/typography'

export function InterfacesView({ active }: { active: boolean }) {
  const { redact } = usePeek()
  const state = useInterfaces({ active })

  return (
    <View
      id="interfaces"
      kicker="Surfaces"
      title="Interfaces"
      description="Desktop and terminal interfaces installed on the hub machine."
      actions={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={state.reload}
            disabled={state.loading}
            aria-busy={state.loading}
          >
            <ArrowsClockwiseIcon
              className={`size-3.5 ${state.loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {state.loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {state.error ? (
          <Notice tone="danger" title="Interface status is unavailable">
            <div className="break-words">{redact(state.error.message)}</div>
            {state.error.hints ? (
              <div className="mt-2 space-y-1">
                <Text as="div" variant="caption">
                  Run these commands on the hub host instead:
                </Text>
                {state.error.hints.map((hint) => (
                  <div key={hint} className="flex items-start gap-2">
                    <InlineCode className="min-w-0 flex-1 break-all px-1.5 py-1 text-foreground">
                      {hint}
                    </InlineCode>
                    <CopyButton value={hint} label="Copy" />
                  </div>
                ))}
              </div>
            ) : null}
          </Notice>
        ) : null}
        {state.interfaces ? (
          <div className="grid items-start gap-3 md:grid-cols-2">
            {INTERFACE_KINDS.map((kind) => (
              <InterfaceCard
                key={kind}
                kind={kind}
                status={interfaceStatusFor(state.interfaces, kind)}
                pending={state.pending}
                failure={state.failure}
                feedback={state.feedback}
                onMutate={state.mutate}
              />
            ))}
          </div>
        ) : state.error ? null : (
          <ListSkeleton
            label="Loading installed interfaces"
            rows={INTERFACE_KINDS.length}
            rowClassName="h-72 rounded-popover"
            className="grid gap-3 md:grid-cols-2"
          />
        )}
      </div>
    </View>
  )
}
