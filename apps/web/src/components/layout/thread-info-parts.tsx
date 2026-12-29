import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { InfoTip } from '@clara/ui/patterns/info-tip'
import type { ReactNode } from 'react'

/** A section's name on the left and its one emphasized value on the right. */
export function InfoHeading({
  label,
  detail,
  value,
}: {
  label: string
  detail?: string
  value: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <Text as="span" variant="inherit" tone="muted" className="shrink-0">
        {label}
      </Text>
      <Text as="span" variant="inherit" className="flex min-w-0 items-baseline gap-2 tabular-nums">
        {detail && (
          <Text as="span" variant="inherit" tone="muted" className="truncate">
            {detail}
          </Text>
        )}
        <Text as="span" variant="body" weight="semibold" className="shrink-0">
          {value}
        </Text>
      </Text>
    </div>
  )
}

export type InfoFact = { label: string; value: string }

/** One supporting label and value below a heading or inside a tip. */
export function InfoRow({ label, value, title }: InfoFact & { title?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4" title={title}>
      <Text as="span" variant="inherit" tone="muted" className="shrink-0">
        {label}
      </Text>
      <Text as="span" variant="inherit" className="min-w-0 tabular-nums wrap-anywhere">
        {value}
      </Text>
    </div>
  )
}

/** A section whose supporting facts open on hover, tap, or from the keyboard. */
export function InfoSection({
  label,
  facts,
  note,
  action,
  className,
  children,
}: {
  label: string
  facts: InfoFact[]
  note?: string
  /** A control shown below the facts inside the tip. */
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  if (facts.length === 0 && !note && !action) return <div className={className}>{children}</div>

  return (
    <InfoTip
      label={label}
      className={className}
      content={
        <div className="space-y-1">
          {facts.map((fact) => (
            <InfoRow key={fact.label} {...fact} />
          ))}
          {note && (
            <Text variant="inherit" tone="muted" className="pt-1">
              {note}
            </Text>
          )}
          {action}
        </div>
      }
    >
      {children}
    </InfoTip>
  )
}

/** A share of a limit: neutral, amber above 70%, and red above 85% or once reached. */
export function UsageBar({
  label,
  percent,
  limited = false,
}: {
  label: string
  percent: number
  limited?: boolean
}) {
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div
        className={cn(
          'h-full rounded-full transition-all',
          limited || percent > 85
            ? 'bg-destructive'
            : percent > 70
              ? 'bg-amber-500'
              : 'bg-foreground/70'
        )}
        style={{ width: `${percent > 0 ? Math.max(2, percent) : 0}%` }}
      />
    </div>
  )
}
