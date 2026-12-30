'use client'

import * as React from 'react'
import { cva } from 'class-variance-authority'
import { cn } from '../lib/utils'
import { Separator } from './separator'
import { Tabs as TabsPrimitive } from 'radix-ui'

type TabsOrientation = 'horizontal' | 'vertical'

const TabsOrientationContext = React.createContext<TabsOrientation>('horizontal')

function Tabs({
  className,
  orientation = 'horizontal',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsOrientationContext.Provider value={orientation}>
      <TabsPrimitive.Root
        data-slot="tabs"
        data-orientation={orientation}
        className={cn('group/tabs flex gap-2 data-horizontal:flex-col', className)}
        {...props}
      />
    </TabsOrientationContext.Provider>
  )
}

const tabsListVariants = cva(
  [
    'group/tabs-list inline-flex w-fit items-center justify-center text-muted-foreground',
    'data-[orientation=horizontal]:h-8 data-[orientation=horizontal]:flex-row',
    'data-[orientation=vertical]:h-fit data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch',
    '[&>[data-slot=tabs-trigger][aria-selected=true]+[data-slot=tabs-separator]]:opacity-0',
    '[&>[data-slot=tabs-separator]:has(+[data-slot=tabs-trigger][aria-selected=true])]:opacity-0',
  ].join(' ')
)

function TabsSeparator({ orientation }: { orientation: TabsOrientation }) {
  if (orientation === 'vertical') {
    return (
      <span data-slot="tabs-separator" className="flex w-full shrink-0 transition-opacity">
        <Separator orientation="horizontal" />
      </span>
    )
  }

  return (
    <span data-slot="tabs-separator" className="flex h-4 shrink-0 self-center transition-opacity">
      <Separator orientation="vertical" className="h-full" />
    </span>
  )
}

function TabsList({
  className,
  children,
  separators = true,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & {
  /** Insert decorative separators between direct items; disable for composite items with actions. */
  separators?: boolean
}) {
  const orientation = React.useContext(TabsOrientationContext)
  const items = React.Children.toArray(children)

  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-orientation={orientation}
      className={cn(tabsListVariants(), className)}
      {...props}
    >
      {separators
        ? items.flatMap((item, index) =>
            index === 0
              ? [item]
              : [<TabsSeparator key={`tabs-separator-${index}`} orientation={orientation} />, item]
          )
        : children}
    </TabsPrimitive.List>
  )
}

const tabsTriggerVariants = cva(
  [
    'relative inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-control px-2.5 text-body font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none select-none',
    'hover:text-foreground aria-selected:bg-primary/10 aria-selected:text-primary aria-selected:hover:text-primary',
    'focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
    'disabled:pointer-events-none disabled:opacity-50',
    'group-data-[orientation=horizontal]/tabs-list:h-full',
    'group-data-[orientation=vertical]/tabs-list:h-auto group-data-[orientation=vertical]/tabs-list:w-full group-data-[orientation=vertical]/tabs-list:justify-start group-data-[orientation=vertical]/tabs-list:py-2',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(' '),
  {
    variants: {
      iconOnly: {
        true: 'px-2',
        false: '',
      },
    },
    defaultVariants: {
      iconOnly: false,
    },
  }
)

function TabsTrigger({
  className,
  icon,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & { icon?: React.ReactNode }) {
  const hasLabel =
    children !== undefined && children !== null && children !== false && children !== ''
  const iconOnly = icon !== undefined && icon !== null && !hasLabel

  return (
    <TabsPrimitive.Trigger
      {...props}
      data-slot="tabs-trigger"
      className={cn(tabsTriggerVariants({ iconOnly }), className)}
    >
      {icon !== undefined && icon !== null ? (
        <span data-slot="tabs-icon" className="inline-flex shrink-0 items-center justify-center">
          {icon}
        </span>
      ) : null}
      {children}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 text-body outline-none', className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
