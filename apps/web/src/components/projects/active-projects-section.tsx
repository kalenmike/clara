import {
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Eye,
  Loader2,
  MessageCircleQuestion,
} from 'lucide-react'
import type { ClaraProject } from '@clara/api-contract'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import { ProjectAvatar } from '@/components/projects/project-avatar'
import { ATTENTION_LABELS, type AttentionKind } from '@/features/notifications/attention'
import { projectLabel } from '@/features/projects/project-list'
import { useProjectAttention } from '@/features/projects/use-project-attention'
import { ACTIVE_PROJECT_LIMIT } from '@/lib/storage'

const KIND_ICONS: Record<AttentionKind, typeof Eye> = {
  error: CircleAlert,
  question: MessageCircleQuestion,
  plan: ClipboardCheck,
  review: Eye,
}

const KIND_CLASSES: Record<AttentionKind, string> = {
  error: 'text-destructive',
  question: 'text-sky-500',
  plan: 'text-amber-500',
  review: 'text-emerald-500',
}

/**
 * The projects kept in the sidebar. The open project is highlighted; the others
 * report what they need without loading their whole session list.
 */
export function ActiveProjectsSection({
  projects,
  activeProjectID,
  onActivate,
  open,
  onOpenChange,
}: {
  projects: readonly ClaraProject[]
  activeProjectID: string | null
  onActivate: (projectID: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (projects.length === 0) return null

  const rows = (
    <div className="space-y-0.5">
      {projects.map((project) => (
        <ActiveProjectRow
          key={project.id}
          project={project}
          active={project.id === activeProjectID}
          onActivate={() => onActivate(project.id)}
        />
      ))}
    </div>
  )

  return (
    <div className="shrink-0 px-2.5 pb-1 md:px-2">
      {projects.length === 1 ? (
        rows
      ) : (
        <Collapsible open={open} onOpenChange={onOpenChange}>
          <CollapsibleTrigger className="flex w-full items-center gap-1.5 rounded-md px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 transition-transform md:size-3',
                open && 'rotate-90'
              )}
            />
            <span>Projects</span>
            <span className="ml-auto min-w-4 pr-1 text-right tabular-nums">
              {projects.length}/{ACTIVE_PROJECT_LIMIT}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>{rows}</CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

function ActiveProjectRow({
  project,
  active,
  onActivate,
}: {
  project: ClaraProject
  active: boolean
  onActivate: () => void
}) {
  const attention = useProjectAttention(project, !active)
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
      <ProjectAvatar project={project} size="xs" />
      <span className="min-w-0 flex-1 truncate text-xs font-medium">{projectLabel(project)}</span>
      {kind && Icon ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex shrink-0 items-center gap-1">
              <Icon className={cn('size-3.5', KIND_CLASSES[kind])} aria-hidden="true" />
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
