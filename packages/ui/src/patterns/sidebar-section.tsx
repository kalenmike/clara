import type { ComponentPropsWithoutRef, ReactNode, Ref } from 'react'
import { CaretRightIcon } from '@phosphor-icons/react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/collapsible'
import { Text } from '../components/typography'
import { cn } from '../lib/utils'

export type SidebarSectionVariant = 'panel' | 'sidebar' | 'group' | 'nested'

const SECTION_STYLES: Record<SidebarSectionVariant, string> = {
  panel: 'shrink-0 border-t',
  sidebar: '',
  group: '',
  nested: '',
}

const HEADER_STYLES: Record<SidebarSectionVariant, string> = {
  panel: 'flex items-center transition-colors hover:state-hover',
  sidebar: 'flex items-center',
  group:
    'flex items-center rounded-control bg-sidebar-accent/80 pr-2.5 shadow-xs ring-1 ring-sidebar-border/70 ring-inset transition-colors hover:state-hover md:pr-2',
  nested: 'flex items-center',
}

const TRIGGER_STYLES: Record<SidebarSectionVariant, string> = {
  panel:
    'group/section-trigger flex min-w-0 flex-1 items-center gap-1.5 rounded-control px-3 py-2 text-left text-caption font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50',
  sidebar:
    'group/section-trigger flex min-w-0 flex-1 items-center gap-1.5 rounded-control px-2.5 py-2.5 text-left text-micro font-medium uppercase tracking-wider text-muted-foreground outline-none transition-colors hover:state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 md:px-2 md:py-1.5',
  group:
    'group/section-trigger flex min-w-0 flex-1 items-center gap-1.5 rounded-control py-2 pl-2.5 pr-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:py-1.5 md:pl-2',
  nested:
    'group/section-trigger flex w-full items-center gap-1 rounded-control py-1 text-left text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring max-md:min-h-11',
}

const CARET_STYLES: Record<SidebarSectionVariant, string> = {
  panel: 'size-3.5 shrink-0 transition-transform group-data-[state=open]/section-trigger:rotate-90',
  sidebar:
    'size-3.5 shrink-0 transition-transform group-data-[state=open]/section-trigger:rotate-90 md:size-3',
  group:
    'size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/section-trigger:rotate-90 md:size-3',
  nested: 'size-3 shrink-0 transition-transform group-data-[state=open]/section-trigger:rotate-90',
}

const CONTENT_STYLES: Record<SidebarSectionVariant, string> = {
  panel: 'px-3 pt-1 pb-3',
  sidebar: '',
  group: '',
  nested: '',
}

const TITLE_STYLES: Record<SidebarSectionVariant, string> = {
  panel: 'min-w-0 truncate',
  sidebar: 'min-w-0 truncate',
  group: 'min-w-0 truncate text-foreground',
  nested: 'min-w-0 truncate',
}

export type SidebarSectionProps = Omit<
  ComponentPropsWithoutRef<'section'>,
  'title' | 'children' | 'ref'
> & {
  as?: 'section' | 'div'
  ref?: Ref<HTMLElement>
  title: ReactNode
  icon?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  variant?: SidebarSectionVariant
  contentPadding?: 'default' | 'none'
  className?: string
  headerClassName?: string
  triggerClassName?: string
  titleClassName?: string
  metaClassName?: string
  actionsClassName?: string
  contentClassName?: string
  children: ReactNode
}

/**
 * A sidebar or side-panel disclosure section with the shared trigger row,
 * rotating caret, optional icon/metadata, and trailing actions.
 */
export function SidebarSection({
  as = 'section',
  ref,
  title,
  icon,
  meta,
  actions,
  open,
  defaultOpen,
  onOpenChange,
  variant = 'panel',
  contentPadding = 'default',
  className,
  headerClassName,
  triggerClassName,
  titleClassName,
  metaClassName,
  actionsClassName,
  contentClassName,
  children,
  ...props
}: SidebarSectionProps) {
  const content = (
    <Collapsible
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      className="flex min-h-0 flex-col"
    >
      <div className={cn(HEADER_STYLES[variant], headerClassName)}>
        <CollapsibleTrigger
          data-navigation-disclosure=""
          data-navigation-item=""
          className={cn(TRIGGER_STYLES[variant], triggerClassName)}
        >
          <CaretRightIcon aria-hidden="true" className={CARET_STYLES[variant]} />
          {icon ? (
            <span className="shrink-0 text-muted-foreground [&_svg]:size-3.5" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <Text
            as="span"
            variant={variant === 'group' ? 'caption' : 'inherit'}
            weight={variant === 'group' ? 'semibold' : 'medium'}
            className={cn(TITLE_STYLES[variant], titleClassName)}
          >
            {title}
          </Text>
          {meta ? (
            <span className={cn('ml-auto flex shrink-0 items-center gap-1.5', metaClassName)}>
              {meta}
            </span>
          ) : null}
        </CollapsibleTrigger>
        {actions ? (
          <div
            className={cn(
              'flex shrink-0 items-center',
              variant !== 'group' && variant !== 'nested' && 'mr-1.5',
              actionsClassName
            )}
          >
            {actions}
          </div>
        ) : null}
      </div>
      <CollapsibleContent
        className={cn(
          contentPadding === 'default' ? CONTENT_STYLES[variant] : undefined,
          contentClassName
        )}
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  )

  const sectionClassName = cn(SECTION_STYLES[variant], className)
  const shared = {
    ...props,
    'data-slot': 'sidebar-section',
    'data-variant': variant,
    className: sectionClassName,
  }

  if (as === 'div') {
    return (
      <div {...shared} ref={ref as Ref<HTMLDivElement>}>
        {content}
      </div>
    )
  }
  return (
    <section {...shared} ref={ref}>
      {content}
    </section>
  )
}
