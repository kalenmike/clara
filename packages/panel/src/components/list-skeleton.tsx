import { Skeleton } from '@clara/ui/components/skeleton'

/** Placeholder rows shaped like the list or cards that replace them. */
export function ListSkeleton({
  label,
  rows,
  rowClassName,
  className = 'space-y-3',
}: {
  /** What is loading, for assistive technology. */
  label: string
  rows: number
  rowClassName: string
  className?: string
}) {
  return (
    <div role="status" aria-label={label} className={className}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className={rowClassName} />
      ))}
    </div>
  )
}
