import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { CaretUpIcon, LinkSimpleIcon, QuotesIcon, XIcon } from '@phosphor-icons/react'
import { describeLineRanges, type LineRange } from '@/features/files/file-lines'

/** Actions for the lines selected in an open file, over the end of the source. */
export function FileSelectionBar({
  ranges,
  onQuote,
  onReference,
  onClear,
}: {
  ranges: readonly LineRange[]
  onQuote: () => void
  onReference: () => void
  onClear: () => void
}) {
  const summary = describeLineRanges(ranges)
  return (
    <section
      aria-label="Selected lines"
      className="absolute inset-x-2 bottom-2 z-10 mx-auto flex w-fit max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-popover border bg-popover p-1.5 pl-3 text-popover-foreground shadow-md"
    >
      <Text
        as="span"
        variant="caption"
        weight="medium"
        className="min-w-0 truncate"
        title={summary}
      >
        {summary}
      </Text>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="max-md:h-11">
            Send to composer
            <CaretUpIcon className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end">
          <DropdownMenuItem onSelect={onQuote} className="max-md:min-h-11">
            <QuotesIcon className="size-4" />
            As quote
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onReference} className="max-md:min-h-11">
            <LinkSimpleIcon className="size-4" />
            As reference
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onClear}
        title="Clear selection (Esc)"
        className="max-md:size-11"
      >
        <XIcon className="size-3.5 max-md:size-5" />
        <span className="sr-only">Clear selection</span>
      </Button>
    </section>
  )
}
