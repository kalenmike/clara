import { ScrollArea } from './scroll-area'

const items = ['Inbox', 'Today', 'Upcoming', 'Projects', 'Threads', 'Archive', 'Drafts', 'Sent']

export default function ScrollAreaDemo() {
  return (
    <ScrollArea className="h-48 w-full max-w-xs rounded-popover border border-border">
      <div className="space-y-1 p-3">
        {items.map((item, index) => (
          <div
            key={item}
            className="flex items-center justify-between rounded-control px-2 py-1.5 text-body hover:bg-muted"
          >
            <span>{item}</span>
            <span className="text-caption text-muted-foreground">{index + 1}</span>
          </div>
        ))}
      </div>
    </ScrollArea>
  )
}
