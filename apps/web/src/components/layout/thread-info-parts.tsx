import type { ReactNode } from 'react'

/** A section's name on the left and its one emphasized value on the right. */
export function InfoHeading({
  label,
  detail,
  value,
  title,
}: {
  label: ReactNode
  detail?: ReactNode
  value: string
  title?: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-2" title={title}>
      <span className="flex shrink-0 items-baseline gap-1.5 text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-baseline gap-2 tabular-nums">
        {detail && <span className="truncate text-muted-foreground">{detail}</span>}
        <span className="shrink-0 text-sm font-semibold">{value}</span>
      </span>
    </div>
  )
}

/** One supporting label and value below a heading. */
export function InfoRow({
  label,
  detail,
  value,
  title,
}: {
  label: string
  detail?: string
  value: string
  title?: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-2" title={title}>
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate tabular-nums">
        {detail && <span className="text-muted-foreground">{detail} · </span>}
        {value}
      </span>
    </div>
  )
}
