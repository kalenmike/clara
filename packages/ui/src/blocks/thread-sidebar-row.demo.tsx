import { Text } from '../components/typography'
import { ThreadSidebarRow, type ThreadSidebarRowLinkProps } from './thread-sidebar-row'

function DemoLink(props: ThreadSidebarRowLinkProps) {
  return (
    <a
      href="#thread-sidebar-row"
      className={props.className}
      onClick={(event) => {
        event.preventDefault()
        props.onClick(event)
      }}
      onKeyDown={props.onKeyDown}
      aria-keyshortcuts={props['aria-keyshortcuts']}
    >
      {props.children}
    </a>
  )
}

const rows = [
  {
    id: 'default',
    title: 'Fix login redirect',
    projectLabel: 'clara',
    age: '2m',
    status: 'idle',
  },
  {
    id: 'active-unread',
    title: 'Refactor relay reconnect',
    projectLabel: 'relay',
    age: '5m',
    status: 'active',
    unread: true,
    subagentsRunning: true,
  },
  {
    id: 'plan',
    title: 'Draft release checklist',
    projectLabel: 'clara',
    age: '1h',
    status: 'plan',
    unread: true,
  },
  {
    id: 'error',
    title: 'Repair CI pipeline',
    projectLabel: 'clara',
    age: '3h',
    status: 'error',
    unread: true,
  },
  {
    id: 'saved',
    title: 'Recovered plan',
    projectLabel: 'clara',
    age: '2d',
    status: 'review',
    saved: true,
  },
  {
    id: 'selected',
    title: 'Ship sidebar blocks',
    age: 'now',
    status: 'review',
    selected: true,
  },
  {
    id: 'bulk-selected',
    title: 'Clean up stale drafts',
    projectLabel: 'clara',
    age: '4d',
    status: 'idle',
    bulkSelected: true,
  },
  {
    id: 'archived',
    title: 'Old rollout notes',
    age: '1w',
    status: 'idle',
    archived: true,
  },
] as const

export default function ThreadSidebarRowDemo() {
  return (
    <div className="flex max-w-sm flex-col gap-1">
      <Text as="p" variant="caption" tone="muted">
        Hover or focus a row to reveal its quick archive control.
      </Text>
      <div className="flex flex-col gap-0.5 rounded-popover border border-border bg-sidebar p-1">
        {rows.map((row) => (
          <ThreadSidebarRow
            key={row.id}
            title={row.title}
            projectLabel={'projectLabel' in row ? row.projectLabel : undefined}
            age={row.age}
            status={row.status}
            unread={'unread' in row ? row.unread : false}
            subagentsRunning={'subagentsRunning' in row ? row.subagentsRunning : false}
            saved={'saved' in row ? row.saved : false}
            selected={'selected' in row ? row.selected : false}
            bulkSelected={'bulkSelected' in row ? row.bulkSelected : false}
            archived={'archived' in row ? row.archived : false}
            supportsHover
            onArchive={() => {}}
            renderLink={(props) => <DemoLink {...props} />}
          />
        ))}
      </div>
    </div>
  )
}
