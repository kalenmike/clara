import { useId, useState, type ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import { cn } from '@clara/ui/lib/utils'
import { CaretDownIcon } from '@phosphor-icons/react'

export type RequestCardTone = 'primary' | 'violet'

const toneStyles: Record<RequestCardTone, { border: string; icon: string }> = {
  primary: { border: 'border-primary/30', icon: 'text-primary' },
  violet: {
    border: ATTENTION_TONE.question.border,
    icon: ATTENTION_TONE.question.text,
  },
}

/**
 * A request above the thread — plan handoff, saved draft, agent question, or
 * permission. It starts expanded, folds to a single header on click, and keeps
 * its own state for as long as the card is mounted.
 */
export function RequestCard({
  title,
  icon: Icon,
  tone = 'violet',
  badge,
  children,
}: {
  title: string
  icon: PhosphorIcon
  tone?: RequestCardTone
  badge?: ReactNode
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(true)
  const bodyID = useId()
  const styles = toneStyles[tone]

  return (
    <section
      aria-label={title}
      className={cn('mx-auto max-w-3xl rounded-popover border bg-card', styles.border)}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={expanded}
        aria-controls={bodyID}
        aria-label={expanded ? `Collapse ${title}` : `Expand ${title}`}
        onClick={() => setExpanded((value) => !value)}
        className="flex h-auto w-full items-center justify-start gap-2 rounded-popover p-3 text-left transition-colors hover:state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-none! max-md:min-h-11"
      >
        <Icon className={cn('size-4 shrink-0', styles.icon)} aria-hidden="true" />
        <Text as="span" variant="caption" weight="medium" className="min-w-0 flex-1 truncate">
          {title}
        </Text>
        {badge ? <span className="shrink-0">{badge}</span> : null}
        <CaretDownIcon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            expanded && 'rotate-180'
          )}
        />
      </Button>
      <div
        id={bodyID}
        aria-hidden={!expanded}
        className={cn(
          'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
          expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        )}
      >
        <div className="min-h-0 overflow-hidden" inert={!expanded}>
          <div className="px-3 pb-3 pl-9">{children}</div>
        </div>
      </div>
    </section>
  )
}
