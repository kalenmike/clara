import { useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'

import type { ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { ThreadStatusIcon } from '@/components/threads/thread-status-icon'
import { resolveSpaceDropIndex } from '@/features/spaces/active-spaces'
import { spaceLabel } from '@/features/spaces/space-list'
import { useSpaceAttention } from '@/features/spaces/use-space-attention'
import { CaretRightIcon, GridFourIcon } from '@phosphor-icons/react'

type DragState = {
  spaceID: string
  pointerID: number
  startIndex: number
  insertionIndex: number
}

/**
 * The spaces kept in the sidebar. The open space is highlighted; the others
 * report what they need without loading their whole thread list.
 */
export function ActiveSpacesSection({
  spaces,
  activeSpaceID,
  onActivate,
  onOpenSelector,
  onMove,
  open,
  onOpenChange,
}: {
  spaces: readonly ClaraSpace[]
  activeSpaceID: string | null
  onActivate: (spaceID: string) => void
  onOpenSelector: () => void
  onMove: (spaceID: string, targetIndex: number) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const rowElements = useRef(new Map<string, HTMLDivElement>())
  const dragRef = useRef<DragState | null>(null)
  const [drag, setDrag] = useState<{
    spaceID: string
    startIndex: number
    insertionIndex: number
  } | null>(null)

  function insertionIndexAt(clientY: number) {
    for (const [index, space] of spaces.entries()) {
      const row = rowElements.current.get(space.id)
      if (!row) continue
      const rect = row.getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) return index
    }
    return spaces.length
  }

  function handlePointerDown(
    spaceID: string,
    index: number,
    event: ReactPointerEvent<HTMLSpanElement>
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      spaceID,
      pointerID: event.pointerId,
      startIndex: index,
      insertionIndex: index,
    }
    setDrag({ spaceID, startIndex: index, insertionIndex: index })
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLSpanElement>) {
    const current = dragRef.current
    if (!current || current.pointerID !== event.pointerId) return
    const insertionIndex = insertionIndexAt(event.clientY)
    if (insertionIndex === current.insertionIndex) return
    dragRef.current = { ...current, insertionIndex }
    setDrag({
      spaceID: current.spaceID,
      startIndex: current.startIndex,
      insertionIndex,
    })
  }

  function finishDrag(event: ReactPointerEvent<HTMLSpanElement>, commit: boolean) {
    const current = dragRef.current
    if (!current || current.pointerID !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
    setDrag(null)
    if (!commit) return
    const targetIndex = resolveSpaceDropIndex(
      current.startIndex,
      current.insertionIndex,
      spaces.length
    )
    if (targetIndex !== current.startIndex) onMove(current.spaceID, targetIndex)
  }

  function handleKeyDown(spaceID: string, index: number, event: ReactKeyboardEvent<HTMLElement>) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    const targetIndex = event.key === 'ArrowUp' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= spaces.length) return
    event.preventDefault()
    onMove(spaceID, targetIndex)
  }

  const dropTargetIndex =
    drag === null
      ? null
      : resolveSpaceDropIndex(drag.startIndex, drag.insertionIndex, spaces.length)

  return (
    <div className="shrink-0 px-2.5 pb-1 md:px-2">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <div className="flex items-center gap-0.5">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:state-hover hover:text-foreground md:px-2 md:py-1.5 md:text-[10px]">
            <CaretRightIcon
              className={cn(
                'size-3.5 shrink-0 transition-transform md:size-3',
                open && 'rotate-90'
              )}
            />
            <span>Spaces</span>
          </CollapsibleTrigger>
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenSelector}
            title="Choose spaces"
            className="size-11 shrink-0 text-muted-foreground hover:text-foreground md:size-8"
          >
            <GridFourIcon className="size-5 md:size-4" />
            <span className="sr-only">Choose spaces</span>
          </Button>
        </div>
        <CollapsibleContent>
          {spaces.length === 0 ? (
            <Text size="xs" tone="muted" className="px-2.5 pb-2 pt-1 md:px-2 md:text-[11px]">
              No spaces selected
            </Text>
          ) : (
            <div className="space-y-0.5">
              {spaces.map((space, index) => (
                <ActiveSpaceRow
                  key={space.id}
                  space={space}
                  slot={index + 1}
                  active={space.id === activeSpaceID}
                  dragging={drag?.spaceID === space.id}
                  dropTarget={
                    drag !== null && drag.spaceID !== space.id && dropTargetIndex === index
                  }
                  onActivate={() => onActivate(space.id)}
                  rowRef={(element) => {
                    if (element) rowElements.current.set(space.id, element)
                    else rowElements.current.delete(space.id)
                  }}
                  onDragPointerDown={(event) => handlePointerDown(space.id, index, event)}
                  onDragPointerMove={handlePointerMove}
                  onDragPointerUp={(event) => finishDrag(event, true)}
                  onDragPointerCancel={(event) => finishDrag(event, false)}
                  onDragKeyDown={(event) => handleKeyDown(space.id, index, event)}
                />
              ))}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function ActiveSpaceRow({
  space,
  slot,
  active,
  dragging,
  dropTarget,
  onActivate,
  rowRef,
  onDragPointerDown,
  onDragPointerMove,
  onDragPointerUp,
  onDragPointerCancel,
  onDragKeyDown,
}: {
  space: ClaraSpace
  slot: number
  active: boolean
  dragging: boolean
  dropTarget: boolean
  onActivate: () => void
  rowRef: (element: HTMLDivElement | null) => void
  onDragPointerDown: (event: ReactPointerEvent<HTMLSpanElement>) => void
  onDragPointerMove: (event: ReactPointerEvent<HTMLSpanElement>) => void
  onDragPointerUp: (event: ReactPointerEvent<HTMLSpanElement>) => void
  onDragPointerCancel: (event: ReactPointerEvent<HTMLSpanElement>) => void
  onDragKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void
}) {
  const attention = useSpaceAttention(space, !active)
  const label = spaceLabel(space)
  const pointerStartY = useRef<number | null>(null)
  const dragMoved = useRef(false)

  return (
    <div
      ref={rowRef}
      data-space-row
      className={cn(
        'group flex select-none items-center gap-0.5 rounded-md transition-colors',
        active
          ? 'state-selected text-foreground'
          : 'text-muted-foreground hover:state-hover hover:text-foreground',
        dragging && 'opacity-50',
        dropTarget && 'ring-1 ring-inset ring-ring'
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={(event) => {
          if (dragMoved.current) {
            dragMoved.current = false
            event.preventDefault()
            return
          }
          onActivate()
        }}
        onKeyDown={onDragKeyDown}
        aria-current={active ? 'page' : undefined}
        aria-keyshortcuts={`Alt+${slot} Alt+ArrowUp Alt+ArrowDown`}
        className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-none! focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className="-m-1 flex shrink-0 cursor-grab touch-none rounded p-1 active:cursor-grabbing"
          onPointerDown={(event) => {
            pointerStartY.current = event.clientY
            dragMoved.current = false
            onDragPointerDown(event)
          }}
          onPointerMove={(event) => {
            if (
              pointerStartY.current !== null &&
              Math.abs(event.clientY - pointerStartY.current) > 4
            ) {
              dragMoved.current = true
            }
            onDragPointerMove(event)
          }}
          onPointerUp={(event) => {
            pointerStartY.current = null
            onDragPointerUp(event)
          }}
          onPointerCancel={(event) => {
            pointerStartY.current = null
            onDragPointerCancel(event)
          }}
        >
          <SpaceAvatar space={space} size="xs" />
        </span>
        <Text as="span" size="xs" weight="medium" className="min-w-0 flex-1 truncate">
          {label}
        </Text>
        {!active && attention.status && (
          <ThreadStatusIcon
            status={attention.status}
            unread={attention.unread}
            size="sm"
            subagentsRunning={attention.subagentsRunning}
          />
        )}
      </Button>
    </div>
  )
}
