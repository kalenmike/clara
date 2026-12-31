import type { ReactNode } from 'react'
import { CaretRightIcon } from '@phosphor-icons/react'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  List,
  ListItem,
  Text,
} from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'

const MAX_DEPTH = 24
const EMPTY = (
  <Text as="span" variant="inherit" tone="muted" aria-hidden="true">
    —
  </Text>
)

/** YAML front matter from a Markdown file, folded away above the preview body. */
export function FrontmatterPanel({
  data,
  className,
}: {
  data: Record<string, unknown>
  className?: string
}) {
  const entries = Object.entries(data)
  if (entries.length === 0) return null

  return (
    <Disclosure
      data-slot="frontmatter"
      className={cn('group mb-5 rounded-popover border border-border bg-muted/30', className)}
    >
      <DisclosureSummary className="flex cursor-pointer list-none items-center gap-2 rounded-popover px-3 py-2 text-muted-foreground outline-none transition-colors select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <CaretRightIcon
          aria-hidden="true"
          className="size-3 shrink-0 transition-transform group-open:rotate-90"
        />
        <Text as="span" variant="caption" weight="medium" tone="inherit">
          Front matter
        </Text>
        <Text as="span" variant="micro" tone="muted" className="ml-auto tabular-nums">
          {entries.length} {entries.length === 1 ? 'field' : 'fields'}
        </Text>
      </DisclosureSummary>
      <div className="border-t border-border px-3 py-2.5">
        <FrontmatterEntries entries={entries} />
      </div>
    </Disclosure>
  )
}

function FrontmatterEntries({
  entries,
  nested = false,
  depth = 0,
}: {
  entries: Array<[string, unknown]>
  nested?: boolean
  depth?: number
}) {
  return (
    <DescriptionList
      variant="caption"
      className={cn(
        'grid grid-cols-[auto_minmax(0,1fr)]',
        nested ? 'gap-x-3 gap-y-1' : 'gap-x-4 gap-y-1.5'
      )}
    >
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <DescriptionTerm className="min-w-0 max-w-40 break-words">
            <Text as="span" variant="inherit" tone="muted" font="mono">
              {key}
            </Text>
          </DescriptionTerm>
          <DescriptionDetails className="min-w-0 break-words">
            <FrontmatterValue value={value} depth={depth} />
          </DescriptionDetails>
        </div>
      ))}
    </DescriptionList>
  )
}

function FrontmatterValue({ value, depth }: { value: unknown; depth: number }): ReactNode {
  if (depth > MAX_DEPTH) {
    return (
      <Text as="span" variant="inherit" tone="muted">
        …
      </Text>
    )
  }
  if (value == null) return EMPTY
  if (typeof value === 'string') {
    if (value.length === 0) return EMPTY
    return <span className="whitespace-pre-wrap">{value}</span>
  }
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <Text as="span" variant="inherit" tone="muted" font="mono">
          []
        </Text>
      )
    }
    return (
      <List plain className="my-0 space-y-1">
        {value.map((item, index) => (
          <ListItem key={index} className="flex min-w-0 gap-2">
            <span
              aria-hidden="true"
              className="mt-[0.45em] size-1 shrink-0 rounded-full bg-muted-foreground/60"
            />
            <span className="min-w-0">
              <FrontmatterValue value={item} depth={depth + 1} />
            </span>
          </ListItem>
        ))}
      </List>
    )
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    if (entries.length === 0) {
      return (
        <Text as="span" variant="inherit" tone="muted" font="mono">
          {'{}'}
        </Text>
      )
    }
    return (
      <div className="border-l border-border pl-3">
        <FrontmatterEntries entries={entries} nested depth={depth + 1} />
      </div>
    )
  }
  return String(value)
}
