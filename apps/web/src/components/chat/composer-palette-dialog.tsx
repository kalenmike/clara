import { useState } from 'react'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@clara/ui/components/command'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import type { ComposerToken, PaletteGroup, PaletteItem } from '@/features/chat/composer-palette'
import {
  BookOpenIcon,
  FileTextIcon,
  LineSegmentIcon,
  RobotIcon,
  SparkleIcon,
} from '@phosphor-icons/react'

const COPY = {
  command: {
    title: 'Commands',
    description: 'Pick a command to run in this thread.',
    placeholder: 'Search commands…',
    empty: 'No commands found.',
  },
  mention: {
    title: 'Mentions',
    description: 'Mention a file, agent, skill, or reference.',
    placeholder: 'Search files, agents, skills…',
    empty: 'No matches. Type to search files.',
  },
} as const

/**
 * The `/` and `@` palette. The composer text owns the query, so the search field
 * edits the token in place and closing the dialog never loses typed text.
 */
export function ComposerPaletteDialog({
  token,
  groups,
  loading,
  onQueryChange,
  onSelect,
  onRemove,
  onClose,
}: {
  token: ComposerToken
  /** Items already filtered by the token's query. */
  groups: readonly PaletteGroup[]
  loading: boolean
  onQueryChange: (query: string) => void
  onSelect: (item: PaletteItem) => void
  /** Backspace on an empty search deletes the trigger itself. */
  onRemove: () => void
  onClose: () => void
}) {
  const [highlighted, setHighlighted] = useState('')
  const copy = COPY[token.kind]

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Tab' && !event.shiftKey) {
      const item = groups
        .flatMap((group) => group.items)
        .find((candidate) => candidate.id === highlighted)
      if (!item) return
      event.preventDefault()
      event.stopPropagation()
      onSelect(item)
      return
    }
    if (event.key === 'Backspace' && token.query === '') {
      event.preventDefault()
      onRemove()
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <Command
          shouldFilter={false}
          value={highlighted}
          onValueChange={setHighlighted}
          className="max-h-[60vh] min-w-0"
        >
          <CommandInput
            value={token.query}
            onValueChange={onQueryChange}
            onKeyDown={onKeyDown}
            placeholder={copy.placeholder}
            aria-label={copy.placeholder}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <CommandList>
            <CommandEmpty>{loading ? 'Loading…' : copy.empty}</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.heading} heading={group.heading}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={item.id}
                    onSelect={() => onSelect(item)}
                    title={item.label}
                    className="items-start"
                  >
                    <PaletteIcon kind={item.kind} />
                    <span className="min-w-0 flex-1">
                      <Text as="span" variant="caption" font="mono" className="block truncate">
                        {item.label}
                      </Text>
                      {item.description && (
                        <Text as="span" variant="caption" tone="muted" className="block truncate">
                          {item.description}
                        </Text>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function PaletteIcon({ kind }: { kind: PaletteItem['kind'] }) {
  const className = 'mt-0.5 size-3.5 text-muted-foreground'
  if (kind === 'command') return <LineSegmentIcon className={className} />
  if (kind === 'file') return <FileTextIcon className={className} />
  if (kind === 'agent') return <RobotIcon className={className} />
  if (kind === 'skill') return <SparkleIcon className={className} />
  return <BookOpenIcon className={className} />
}
