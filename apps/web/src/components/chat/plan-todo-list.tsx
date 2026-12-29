import type { ReactNode } from 'react'

import { CircleIcon, CheckCircleIcon, RecordIcon, ProhibitIcon } from '@phosphor-icons/react'
import { List, ListItem, Text } from '@clara/ui/components/typography'
import type { PlanTodo, PlanTodoStatus } from '@/features/chat/thread-plan'
import { cn } from '@clara/ui/lib/utils'

/**
 * Read-only checklist shared by the thread Plan dock and running agents. Color
 * and weight mark only the current step, so it stands out from finished ones.
 */
export function PlanTodoList({
  todos,
  className,
  renderContent,
}: {
  todos: readonly PlanTodo[]
  className?: string
  /** Replaces an item's text, such as to mark find matches in it. */
  renderContent?: (todo: PlanTodo, index: number) => ReactNode
}) {
  return (
    <List plain className={cn('space-y-1.5', className)}>
      {todos.map((todo, index) => (
        <PlanTodoRow key={`${index}:${todo.content}`} todo={todo}>
          {renderContent?.(todo, index) ?? todo.content}
        </PlanTodoRow>
      ))}
    </List>
  )
}

function PlanTodoRow({ todo, children }: { todo: PlanTodo; children: ReactNode }) {
  const Icon = iconFor(todo.status)

  return (
    <ListItem className="flex items-start gap-1.5">
      <Icon className={cn('mt-0.5 size-3.5 shrink-0', colorFor(todo.status))} />
      <Text
        as="span"
        variant="inherit"
        weight={todo.status === 'in_progress' ? 'semibold' : undefined}
        className={cn(
          'thread-message-small min-w-0 break-words leading-snug',
          todo.status === 'completed' && 'text-muted-foreground',
          todo.status === 'cancelled' && 'text-muted-foreground/60 line-through'
        )}
      >
        <span className="sr-only">{labelFor(todo.status)}: </span>
        {children}
      </Text>
    </ListItem>
  )
}

function iconFor(status: PlanTodoStatus) {
  switch (status) {
    case 'completed':
      return CheckCircleIcon
    case 'in_progress':
      return RecordIcon
    case 'cancelled':
      return ProhibitIcon
    default:
      return CircleIcon
  }
}

function colorFor(status: PlanTodoStatus): string {
  switch (status) {
    case 'completed':
      return 'text-muted-foreground/60'
    case 'in_progress':
      return 'text-emerald-500'
    case 'cancelled':
      return 'text-muted-foreground/50'
    default:
      return 'text-muted-foreground'
  }
}

function labelFor(status: PlanTodoStatus): string {
  switch (status) {
    case 'completed':
      return 'Completed'
    case 'in_progress':
      return 'In progress'
    case 'cancelled':
      return 'Cancelled'
    default:
      return 'Pending'
  }
}
