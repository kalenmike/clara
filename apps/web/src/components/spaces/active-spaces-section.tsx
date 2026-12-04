import {
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Eye,
  LayoutGrid,
  Loader2,
  MessageCircleQuestion,
} from 'lucide-react'
import type { ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { ATTENTION_LABELS, type AttentionKind } from '@/features/notifications/attention'
import { ATTENTION_TONE } from '@/features/notifications/attention-tone'
import { spaceLabel } from '@/features/spaces/space-list'
import { useSpaceAttention } from '@/features/spaces/use-space-attention'

const KIND_ICONS: Record<AttentionKind, typeof Eye> = {
  error: CircleAlert,
  question: MessageCircleQuestion,
  plan: ClipboardCheck,
  review: Eye,
}

/**
 * The spaces kept in the sidebar. The open space is highlighted; the others
 * report what they need without loading their whole session list.
 */
export function ActiveSpacesSection({
  spaces,
  activeSpaceID,
  onActivate,
  onOpenSelector,
  open,
  onOpenChange,
}: {
  spaces: readonly ClaraSpace[]
  activeSpaceID: string | null
  onActivate: (spaceID: string) => void
  onOpenSelector: () => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <div className="shrink-0 px-2.5 pb-1 md:px-2">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex items-center gap-0.5">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 transition-transform md:size-3',
                open && 'rotate-90'
              )}
            />
            <span>Spaces</span>
          </CollapsibleTrigger>
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenSelector}
            title="Choose spaces"
            className="size-11 shrink-0 text-muted-foreground hover:text-foreground md:size-8"
          >
            <LayoutGrid className="size-5 md:size-4" />
            <span className="sr-only">Choose spaces</span>
          </Button>
        </div>
        <CollapsibleContent>
          {spaces.length === 0 ? (
            <p className="px-2.5 pb-2 pt-1 text-xs text-muted-foreground md:px-2 md:text-[11px]">
              No spaces yet
            </p>
          ) : (
            <div className="space-y-0.5">
              {spaces.map((space) => (
                <ActiveSpaceRow
                  key={space.id}
                  space={space}
                  active={space.id === activeSpaceID}
                  onActivate={() => onActivate(space.id)}
                />
              ))}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function ActiveSpaceRow({
  space,
  active,
  onActivate,
}: {
  space: ClaraSpace
  active: boolean
  onActivate: () => void
}) {
  const attention = useSpaceAttention(space, !active)
  const kind = active ? null : attention.kind
  const Icon = kind ? KIND_ICONS[kind] : null
  const count = kind ? attention.counts[kind] : 0

  return (
    <button
      type="button"
      onClick={onActivate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
        'outline-none focus-visible:ring-2 focus-visible:ring-ring',
        active
          ? 'bg-sidebar-accent text-foreground'
          : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
      )}
    >
      <SpaceAvatar space={space} size="xs" />
      <span className="min-w-0 flex-1 truncate text-xs font-medium">{spaceLabel(space)}</span>
      {kind && Icon ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex shrink-0 items-center gap-1">
              <Icon className={cn('size-3.5', ATTENTION_TONE[kind].text)} aria-hidden="true" />
              {count > 1 && <span className="text-[10px] tabular-nums">{count}</span>}
              <span className="sr-only">{ATTENTION_LABELS[kind]}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">
            {ATTENTION_LABELS[kind]}
            {count > 1 ? ` · ${count}` : ''}
          </TooltipContent>
        </Tooltip>
      ) : !active && attention.running > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex shrink-0 items-center">
              <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">Running</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="right">Running</TooltipContent>
        </Tooltip>
      ) : null}
    </button>
  )
}
