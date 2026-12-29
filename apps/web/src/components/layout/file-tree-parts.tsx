import { cn } from '@clara/ui/lib/utils'
import { ListItem, Text } from '@clara/ui/components/typography'
import { INDENT, ROW_PADDING } from '@/components/layout/file-tree-layout'
import {
  FILE_STATUS_COLOR,
  FILE_STATUS_LABEL,
  FILE_STATUS_NAME,
  type FileStatus,
} from '@/features/git/file-status'

export function StatusLetter({ status }: { status: FileStatus }) {
  return (
    <Text
      as="span"
      variant="micro"
      font="mono"
      className={cn('ml-auto shrink-0', FILE_STATUS_COLOR[status])}
      title={FILE_STATUS_NAME[status]}
    >
      <span aria-hidden>{FILE_STATUS_LABEL[status]}</span>
      <span className="sr-only">{FILE_STATUS_NAME[status]}</span>
    </Text>
  )
}

/** A guide under the parent folder's arrow, above row highlights. */
export function TreeGuide({ depth }: { depth: number }) {
  if (depth === 0) return null
  return (
    <ListItem
      role="presentation"
      className="pointer-events-none absolute inset-y-0 z-10 w-px bg-border"
      style={{ left: ROW_PADDING + (depth - 1) * INDENT + 6 }}
    />
  )
}
