import { useState } from 'react'
import { cn } from '../lib/utils'
import { dialogSurfaceClass } from '../lib/surface-skins'
import { Button } from './button'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './command'

const pages = ['Inbox', 'Calendar', 'Search', 'Settings']

function CommandDemo() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Open command palette
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Command palette"
        description="Search pages"
      >
        <Command>
          <CommandInput placeholder="Search pages..." />
          <CommandList>
            <CommandEmpty>No results found.</CommandEmpty>
            <CommandGroup heading="Pages">
              {pages.map((page) => (
                <CommandItem key={page} value={page}>
                  {page}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

function CommandPanel({ query }: { query?: string }) {
  return (
    <div className={cn(dialogSurfaceClass, 'mx-auto w-full max-w-md overflow-hidden p-0')}>
      <Command value={query}>
        <CommandInput placeholder="Search pages..." />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Pages">
            {pages.map((page) => (
              <CommandItem key={page} value={page}>
                {page}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </div>
  )
}

function CommandResultsState() {
  return <CommandPanel />
}

function CommandEmptyState() {
  return <CommandPanel query="qwerty" />
}

export default Object.assign(CommandDemo, {
  states: [
    { label: 'Results', render: CommandResultsState },
    { label: 'Empty', render: CommandEmptyState },
  ],
})
