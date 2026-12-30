import { useState } from 'react'
import { ChatCircleDotsIcon, MagnifyingGlassIcon, MoonIcon, SunIcon } from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import { useTheme } from 'next-themes'
import { useLocation, useNavigate } from 'react-router'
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
import { useClaraConnection } from '@clara/sdk-react'
import { visibleSidebarNavItems } from '@/components/layout/sidebar-nav'
import { FindThreadForm } from '@/components/master-control/find-thread-form'
import {
  chatReturnPath,
  looksLikeThreadReference,
  matchesCommand,
  parseThreadReference,
} from '@/features/master-control/master-control'
import { useOpenThread } from '@/features/master-control/use-open-thread'
import { lastChatEntryPath } from '@/features/spaces/active-thread'
import { labEngineReachable } from '@/lib/desktop-lab'
import type { ReturnRouteState } from '@/lib/routes'
import { isDesktop } from '@/lib/runtime'

type MasterCommand = {
  key: string
  label: string
  keywords?: string
  icon: PhosphorIcon
  run: () => void
}

/** Mount only while open: every visit starts at the command list. */
export function MasterControlDialog({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<'commands' | 'find-thread'>('commands')
  const [query, setQuery] = useState('')
  const [reference, setReference] = useState('')
  const lookup = useOpenThread(onClose)
  const { relayStatus } = useClaraConnection()
  const { resolvedTheme, setTheme } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()

  const dark = resolvedTheme === 'dark'
  const chatPath = chatReturnPath(location, lastChatEntryPath())
  // Moving between full-window screens keeps the thread the person came from.
  const returnState: ReturnRouteState = {
    from: chatPath ?? location.pathname + location.search + location.hash,
  }

  const groups: Array<{ heading: string; commands: MasterCommand[] }> = [
    {
      heading: 'Threads',
      commands: [
        {
          key: 'find-thread',
          label: 'Find thread…',
          keywords: 'open id go to',
          icon: MagnifyingGlassIcon,
          run: () => setView('find-thread'),
        },
      ],
    },
    {
      heading: 'Go to',
      commands: [
        ...(chatPath
          ? [
              {
                key: 'chat',
                label: 'Chat',
                keywords: 'go to open back space thread home',
                icon: ChatCircleDotsIcon,
                run: () => {
                  // Replaces the entry, like the header's Back to chat button.
                  navigate(chatPath, { replace: true })
                  onClose()
                },
              },
            ]
          : []),
        ...visibleSidebarNavItems(isDesktop, labEngineReachable(relayStatus)).map((item) => ({
          key: item.key,
          label: item.label,
          keywords: 'go to open',
          icon: item.icon,
          run: () => {
            navigate(item.to, { state: returnState })
            onClose()
          },
        })),
      ],
    },
    {
      heading: 'Appearance',
      commands: [
        {
          key: 'theme',
          label: dark ? 'Switch to light mode' : 'Switch to dark mode',
          keywords: 'toggle theme appearance',
          icon: dark ? SunIcon : MoonIcon,
          run: () => {
            setTheme(dark ? 'light' : 'dark')
            onClose()
          },
        },
      ],
    },
  ]

  const pastedID = looksLikeThreadReference(query) ? parseThreadReference(query) : null
  const visibleGroups = pastedID
    ? [
        {
          heading: 'Threads',
          commands: [
            {
              key: 'open-pasted-thread',
              label: `Open thread ${pastedID}`,
              icon: MagnifyingGlassIcon,
              run: () => {
                // The find view shows progress and any error for this lookup.
                setReference(pastedID)
                setView('find-thread')
                lookup.open(pastedID)
              },
            },
          ],
        },
      ]
    : groups
        .map((group) => ({
          ...group,
          commands: group.commands.filter((command) => matchesCommand(command, query.trim())),
        }))
        .filter((group) => group.commands.length > 0)

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      {/* Phones pin it to the top, below the status bar or Dynamic Island, which
          also keeps it clear of the on-screen keyboard. */}
      <DialogContent className="top-[calc(var(--safe-top)_+_0.5rem)] translate-y-0 md:top-1/4 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="px-4 pt-4 pr-12">
          <DialogTitle>{view === 'commands' ? 'Master Control' : 'Find thread'}</DialogTitle>
          <DialogDescription>
            {view === 'commands'
              ? 'Run a command, or paste a thread ID.'
              : 'Open a thread from any Space by its ID.'}
          </DialogDescription>
        </DialogHeader>
        {view === 'commands' ? (
          // cmdk's vim bindings would claim Ctrl+P, which closes this dialog.
          <Command shouldFilter={false} vimBindings={false} className="min-w-0">
            <CommandInput
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search commands…"
              aria-label="Search commands"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <CommandList className="max-h-[min(24rem,40dvh)] md:max-h-[min(24rem,50dvh)]">
              <CommandEmpty>No commands found.</CommandEmpty>
              {visibleGroups.map((group) => (
                <CommandGroup key={group.heading} heading={group.heading}>
                  {group.commands.map((command) => (
                    <CommandItem key={command.key} value={command.key} onSelect={command.run}>
                      <command.icon className="text-muted-foreground" />
                      <span className="min-w-0 truncate">{command.label}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        ) : (
          <FindThreadForm
            value={reference}
            pending={lookup.pending}
            error={lookup.error}
            onChange={(value) => {
              setReference(value)
              if (lookup.error) lookup.reset()
            }}
            onSubmit={() => lookup.open(parseThreadReference(reference))}
            onBack={() => {
              lookup.reset()
              setView('commands')
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
