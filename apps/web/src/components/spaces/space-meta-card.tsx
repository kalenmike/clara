import type { ReactNode } from 'react'
import type { ClaraSpace } from '@clara/api-contract'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { formatDateTime } from '@/lib/format'
import { Text } from '@clara/ui/components/typography'
import { InfoIcon } from '@phosphor-icons/react'

export function SpaceMetaCard({ space }: { space: ClaraSpace }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <InfoIcon className="size-4" /> Space details
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        <InfoRow label="ID" mono>
          {space.id}
        </InfoRow>
        <InfoRow label="Created">{formatDateTime(space.time.created)}</InfoRow>
        <InfoRow label="Updated">{formatDateTime(space.time.updated)}</InfoRow>
        <InfoRow label="Active">{formatDateTime(space.time.active)}</InfoRow>
        {space.time.archived !== undefined && (
          <InfoRow label="Archived">{formatDateTime(space.time.archived)}</InfoRow>
        )}
      </CardContent>
    </Card>
  )
}

function InfoRow({
  label,
  mono,
  children,
}: {
  label: string
  mono?: boolean
  children: ReactNode
}) {
  return (
    <div className="min-w-0 space-y-1">
      <Text as="div" variant="caption" tone="muted">
        {label}
      </Text>
      <Text
        as="div"
        variant={mono ? 'caption' : 'body'}
        font={mono ? 'mono' : 'sans'}
        className="break-words"
      >
        {children}
      </Text>
    </div>
  )
}
