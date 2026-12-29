import { useDeferredValue, useMemo } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretRightIcon,
  CopyIcon,
  DotsThreeIcon,
  GlobeSimpleIcon,
  LinkSimpleIcon,
} from '@phosphor-icons/react'
import { toast } from '@clara/ui/components/sonner'
import { collectThreadLinks, type ThreadLink } from '@/features/chat/thread-links'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatCompactAge, formatDateTime } from '@/lib/format'

const ACTION = 'size-6 shrink-0 text-muted-foreground max-md:size-11'

/** External links the thread exposed; local files stay in Artifacts. */
export function LinksPanel({ messages }: { messages: ClaraThreadMessage[] }) {
  const [open, setOpen] = usePersistentAccordion('links')
  const deferredMessages = useDeferredValue(messages)
  const { links, truncated } = useMemo(
    () => collectThreadLinks(deferredMessages),
    [deferredMessages]
  )

  return (
    <section aria-label="Links" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center transition-colors hover:state-hover">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <GlobeSimpleIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Links</span>
            {links.length > 0 && (
              <span className="ml-auto text-[11px] font-normal text-muted-foreground tabular-nums">
                {links.length}
                {truncated && '+'}
              </span>
            )}
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="px-1.5 pt-1 pb-3">
          {links.length > 0 ? (
            <ul>
              {links.map((link) => (
                <LinkRow key={link.url} link={link} />
              ))}
            </ul>
          ) : (
            <p className="px-1.5 text-[11px] text-muted-foreground">
              No links yet. External links shared or opened in this thread show here.
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

function LinkRow({ link }: { link: ThreadLink }) {
  const { host, short } = linkParts(link.url)
  const title = link.label ?? host

  return (
    <li className="flex items-center rounded-md hover:state-hover">
      <a
        href={link.url}
        target="_blank"
        rel="noreferrer"
        title={`${link.url}\n${formatDateTime(link.time)}`}
        className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left text-[11px] max-md:min-h-11 max-md:text-sm"
      >
        <LinkSimpleIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{title}</span>
          <span className="block truncate text-[10px] text-muted-foreground">{short}</span>
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
          {formatCompactAge(link.time)}
        </span>
      </a>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className={ACTION}>
            <DotsThreeIcon className="size-4 max-md:size-5" />
            <span className="sr-only">Actions for {title}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void copyLink(link.url)}>
            <CopyIcon /> Copy link
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

function linkParts(url: string): { host: string; short: string } {
  try {
    const parsed = new URL(url)
    return {
      host: parsed.host,
      short: `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`.replace(/\/$/, ''),
    }
  } catch {
    return { host: url, short: url }
  }
}

async function copyLink(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.success('Link copied')
  } catch {
    toast.error('Could not copy to the clipboard.')
  }
}
