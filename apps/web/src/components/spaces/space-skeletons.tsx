import { Card, CardContent, CardHeader } from '@clara/ui/components/card'
import { Separator } from '@clara/ui/components/separator'
import { Skeleton } from '@clara/ui/components/skeleton'

/** Matches the `SpaceCard` grid. */
export function SpaceListSkeleton() {
  return (
    <div role="status" aria-label="Loading spaces" className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} className="gap-3 py-4">
          <CardHeader className="px-4">
            <div className="flex items-start gap-3">
              <Skeleton className="size-8 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2 py-0.5">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4">
            <div className="flex min-h-5 items-center justify-between gap-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-32" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

/** Matches the `SpaceOverviewCard` header, counts, and device list. */
export function SpaceDetailSkeleton() {
  return (
    <Card role="status" aria-label="Loading space">
      <CardHeader>
        <Skeleton className="h-4 w-20" />
        <div className="flex items-start gap-3 pt-4">
          <Skeleton className="size-10 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex min-h-5 items-center">
          <Skeleton className="h-3 w-32" />
        </div>
        <Separator />
        <div className="space-y-3">
          <Skeleton className="h-8 w-44 max-md:h-11" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </CardContent>
    </Card>
  )
}
