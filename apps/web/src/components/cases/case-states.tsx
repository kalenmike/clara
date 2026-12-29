import type { ReactNode } from 'react'
import { StackIcon, WarningIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'

export function CaseListSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: 4 }).map((_, index) => (
        <Card key={index} className="h-44 py-4">
          <CardHeader className="space-y-3 px-4">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </CardHeader>
          <CardContent className="space-y-3 px-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function CaseDetailSkeleton() {
  return (
    <div className="space-y-4">
      <Card className="py-4">
        <CardHeader className="space-y-3 px-4">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-4 w-40" />
        </CardHeader>
      </Card>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  )
}

export function CaseErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <WarningIcon className="size-8 text-muted-foreground" />
      <Text as="p" weight="medium" className="mt-3">
        Could not load Cases
      </Text>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-sm break-words">
        {message}
      </Text>
      <Button className="mt-4" size="sm" variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}

export function CaseEmptyState({
  title = 'No Cases yet',
  description,
  action,
}: {
  title?: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <StackIcon className="size-8 text-muted-foreground" />
      <Text as="p" weight="medium" className="mt-3">
        {title}
      </Text>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        {description}
      </Text>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
