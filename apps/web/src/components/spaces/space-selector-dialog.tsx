import { useEffect, useMemo, useState } from 'react'
import type { ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { spaceLabel, spaceProjectSummary } from '@/features/spaces/space-list'
import { ACTIVE_SPACE_LIMIT } from '@/lib/storage'
import { FolderPlusIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'

/**
 * Pick the spaces kept in the sidebar. The open space cannot be removed
 * from here; switching to another space is how the view changes.
 */
export function SpaceSelectorDialog({
  open,
  onOpenChange,
  spaces,
  selectedIDs,
  activeSpaceID,
  loading = false,
  onToggle,
  onNewSpace,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  spaces: readonly ClaraSpace[]
  selectedIDs: readonly string[]
  activeSpaceID: string | null
  loading?: boolean
  onToggle: (spaceID: string) => void
  onNewSpace: () => void
}) {
  const [search, setSearch] = useState('')
  const selected = useMemo(() => new Set(selectedIDs), [selectedIDs])
  const full = selectedIDs.length >= ACTIVE_SPACE_LIMIT
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return spaces
    return spaces.filter((space) => {
      const label = spaceLabel(space).toLowerCase()
      const summary = spaceProjectSummary(space).toLowerCase()
      return label.includes(query) || summary.includes(query)
    })
  }, [spaces, search])

  useEffect(() => {
    if (!open) setSearch('')
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Spaces</DialogTitle>
          <DialogDescription>
            Keep up to {ACTIVE_SPACE_LIMIT} spaces in the sidebar. The space you are viewing always
            stays selected.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search spaces"
            aria-label="Search spaces"
            className="pl-9"
          />
        </div>

        {full && (
          <Text variant="caption" tone="muted" className="-mt-2">
            {ACTIVE_SPACE_LIMIT} spaces selected. Remove one to add another.
          </Text>
        )}

        <div className="-mx-1 max-h-[min(55vh,22rem)] overflow-y-auto px-1">
          {loading && (
            <Text tone="muted" className="px-2 py-6 text-center">
              Loading spaces…
            </Text>
          )}
          {!loading && filtered.length === 0 && (
            <Text tone="muted" className="px-2 py-6 text-center">
              {spaces.length === 0 ? 'No spaces yet.' : 'No spaces match your search.'}
            </Text>
          )}
          {!loading &&
            filtered.map((space) => {
              const isActive = space.id === activeSpaceID
              const checked = selected.has(space.id)
              const disabled = isActive || (!checked && full)
              const optionID = `space-option-${space.id}`
              return (
                <Label
                  key={space.id}
                  htmlFor={optionID}
                  className={cn(
                    'flex items-center gap-3 rounded-control px-2 py-2 font-normal',
                    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:state-hover'
                  )}
                >
                  <Checkbox
                    id={optionID}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggle(space.id)}
                  />
                  <SpaceAvatar space={space} size="sm" />
                  <span className="min-w-0 flex-1">
                    <Text as="span" className="block truncate">
                      {spaceLabel(space)}
                    </Text>
                    <Text as="span" variant="caption" tone="muted" className="block truncate">
                      {spaceProjectSummary(space)}
                    </Text>
                  </span>
                  {isActive && (
                    <Text as="span" variant="caption" tone="muted">
                      Current
                    </Text>
                  )}
                </Label>
              )
            })}
        </div>

        <DialogFooter className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onNewSpace}
            className="justify-start"
          >
            <FolderPlusIcon className="size-3.5" />
            New space
          </Button>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <Text as="span" variant="caption" tone="muted" className="tabular-nums">
              {selectedIDs.length} of {ACTIVE_SPACE_LIMIT}
            </Text>
            <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
