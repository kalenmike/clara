import { useDeferredValue, useMemo } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { List, ListItem, Text, TextLink } from '@clara/ui/components/typography'
import { EmptyState } from '@clara/ui/patterns/empty-state'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import { CopyIcon, DotsThreeIcon, GlobeSimpleIcon, LinkSimpleIcon } from '@phosphor-icons/react'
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
    <SidebarSection
      aria-label="Links"
      title="Links"
      icon={<GlobeSimpleIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={
        links.length > 0 ? (
          <Text as="span" variant="caption" tone="muted" className="tabular-nums">
            {links.length}
            {truncated && '+'}
          </Text>
        ) : undefined
      }
      contentPadding="none"
      contentClassName="px-1.5 pt-1 pb-3"
    >
      {links.length > 0 ? (
        <List plain>
          {links.map((link) => (
            <LinkRow key={link.url} link={link} />
          ))}
        </List>
      ) : (
        <EmptyState
          icon={<GlobeSimpleIcon />}
          title="No links yet"
          description="Links shared in this thread show here."
          className="mx-1.5"
        />
      )}
    </SidebarSection>
  )
}

function LinkRow({ link }: { link: ThreadLink }) {
  const { host, short } = linkParts(link.url)
  const title = link.label ?? host

  return (
    <ListItem className="flex items-center rounded-control hover:state-hover">
      <TextLink
        href={link.url}
        data-navigation-item=""
        target="_blank"
        rel="noreferrer"
        title={`${link.url}\n${formatDateTime(link.time)}`}
        variant="quiet"
        className="flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-left text-inherit max-md:min-h-11"
      >
        <LinkSimpleIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <Text as="span" variant="caption" className="block truncate">
            {title}
          </Text>
          <Text as="span" variant="micro" tone="muted" className="block truncate">
            {short}
          </Text>
        </span>
        <Text as="span" variant="micro" tone="muted" className="shrink-0 tabular-nums">
          {formatCompactAge(link.time)}
        </Text>
      </TextLink>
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
    </ListItem>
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
