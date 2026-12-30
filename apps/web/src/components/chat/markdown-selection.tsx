/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import { toast } from '@clara/ui/components/sonner'
import { Button } from '@clara/ui/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { Text } from '@clara/ui/components/typography'
import {
  buildOutline,
  describeSelection,
  expandRange,
  headingLevel,
  rangeForBlock,
  reduceRange,
  sameRange,
  sectionByStart,
  sectionPath,
  sliceSelection,
  tagLabel,
  unionRange,
  type MarkdownBlock,
  type MarkdownRange,
  type OutlineNode,
} from '@/features/chat/markdown-blocks'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { cn } from '@clara/ui/lib/utils'
import {
  CaretDownIcon,
  CaretUpIcon,
  CopyIcon,
  PlusIcon,
  XIcon,
  ArrowBendRightUpIcon,
  CursorTextIcon,
} from '@phosphor-icons/react'

type PartBlock = MarkdownBlock & { element: HTMLElement; parent?: PartBlock }

type RegisteredPart = {
  source: string
  element: HTMLElement
  blocks: PartBlock[]
  outline: OutlineNode
}

type ReplySelection = MarkdownRange & { part: number }

type SelectionContextValue = {
  active: boolean
  register: (index: number, source: string, element: HTMLElement | null) => (() => void) | undefined
  move: (index: number, event: PointerEvent<HTMLElement>) => void
  leave: (index: number) => void
  select: (index: number, event: MouseEvent<HTMLElement>) => void
  key: (index: number, event: KeyboardEvent<HTMLElement>) => void
}

const SelectionContext = createContext<SelectionContextValue | null>(null)

/**
 * The element above the transcript that holds the selection bar. The provider
 * lives inside a virtualized row, so the page hands it a slot to portal into.
 */
export const SelectionBarSlotContext = createContext<HTMLElement | null>(null)

const SELECTED = 'data-md-selected'
const PREVIEW = 'data-md-preview'

/** Every block with source offsets, outer blocks before the ones inside them. */
function blockElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-md-start]'))
}

function readPart(source: string, element: HTMLElement): RegisteredPart {
  const blocks: PartBlock[] = []
  const byElement = new Map<Element, PartBlock>()

  for (const child of blockElements(element)) {
    const start = Number(child.dataset.mdStart)
    const end = Number(child.dataset.mdEnd)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue

    const tag = child.dataset.mdTag || child.tagName.toLowerCase()
    const level = Number(child.dataset.mdLevel) || headingLevel(tag)
    const text =
      (tag === 'code' || tag === 'pre'
        ? child.querySelector('pre')?.textContent
        : child.textContent) ?? ''
    const label = text.replace(/\s+/g, ' ').trim().slice(0, 80)
    const outer = child.parentElement?.closest('[data-md-start]')
    const parent = outer ? byElement.get(outer) : undefined
    const block: PartBlock = { start, end, tag, level, label, element: child, parent }
    byElement.set(child, block)

    child.tabIndex = 0
    child.setAttribute('role', 'button')
    child.setAttribute('data-md-selectable', 'true')
    child.setAttribute('aria-label', `${tagLabel(tag)}${label ? `: ${label}` : ''}`)

    blocks.push(block)
  }

  return { source, element, blocks, outline: buildOutline(blocks, source.length) }
}

function hoverBlock(part: RegisteredPart, target: EventTarget | null): PartBlock | null {
  if (!(target instanceof Element)) return null
  // The smallest block under the pointer; Expand reaches the ones around it.
  const node = target.closest('[data-md-selectable]')
  if (!node || !part.element.contains(node)) return null
  return part.blocks.find((block) => block.element === node) ?? null
}

function inRange(block: MarkdownRange, range: MarkdownRange): boolean {
  return block.start >= range.start && block.end <= range.end
}

function paint(
  part: RegisteredPart | undefined,
  attribute: string,
  range: MarkdownRange | null
): void {
  if (!part) return
  for (const block of part.blocks) {
    // Paint the outermost blocks only, so nested ones do not stack highlights.
    if (range && inRange(block, range) && !(block.parent && inRange(block.parent, range))) {
      block.element.setAttribute(attribute, 'true')
    } else {
      block.element.removeAttribute(attribute)
    }
  }
}

export function MarkdownSelectionProvider({
  active,
  onExit,
  onForward,
  onInsert,
  children,
}: {
  active: boolean
  onExit: () => void
  onForward: (text: string) => void
  /** Add the selected text to the current composer. */
  onInsert: (text: string) => void
  children: ReactNode
}) {
  const barSlot = useContext(SelectionBarSlotContext)
  const parts = useRef(new Map<number, RegisteredPart>())
  const previewRef = useRef<{ part: number; range: MarkdownRange; block: PartBlock } | null>(null)
  const selectionRef = useRef<ReplySelection | null>(null)
  /** The block last picked, which Reduce narrows back toward. */
  const [anchor, setAnchor] = useState<ReplySelection | null>(null)
  const [selection, setSelection] = useState<ReplySelection | null>(null)
  const [expandHistory, setExpandHistory] = useState<ReplySelection[]>([])
  const [hover, setHover] = useState<{ label: string; top: number; left: number } | null>(null)

  const updateSelection = useCallback((next: ReplySelection | null) => {
    selectionRef.current = next
    setSelection(next)
  }, [])

  const register = useCallback((index: number, source: string, element: HTMLElement | null) => {
    const previous = parts.current.get(index)
    if (previous) {
      for (const block of previous.blocks) {
        block.element.removeAttribute('data-md-selectable')
        block.element.removeAttribute('role')
        block.element.removeAttribute('tabindex')
        block.element.removeAttribute('aria-label')
        block.element.removeAttribute(SELECTED)
        block.element.removeAttribute(PREVIEW)
      }
    }

    if (!element) {
      parts.current.delete(index)
      return
    }

    parts.current.set(index, readPart(source, element))
    return () => {
      const part = parts.current.get(index)
      if (!part) return
      for (const block of part.blocks) {
        block.element.removeAttribute('data-md-selectable')
        block.element.removeAttribute('role')
        block.element.removeAttribute('tabindex')
        block.element.removeAttribute('aria-label')
        block.element.removeAttribute(SELECTED)
        block.element.removeAttribute(PREVIEW)
      }
      parts.current.delete(index)
    }
  }, [])

  const clearPreview = useCallback(() => {
    const current = previewRef.current
    if (current) {
      paint(parts.current.get(current.part), PREVIEW, null)
      previewRef.current = null
    }
    setHover((value) => (value === null ? value : null))
  }, [])

  const move = useCallback(
    (index: number, event: PointerEvent<HTMLElement>) => {
      const part = parts.current.get(index)
      if (!part) return

      const block = hoverBlock(part, event.target)
      if (!block) {
        clearPreview()
        return
      }
      if (previewRef.current?.part === index && previewRef.current.block === block) return

      const previous = previewRef.current
      paint(previous ? parts.current.get(previous.part) : undefined, PREVIEW, null)
      const range = rangeForBlock(part.outline, block)
      paint(part, PREVIEW, range)
      previewRef.current = { part: index, range, block }

      const rect = block.element.getBoundingClientRect()
      const above = rect.top > 44
      setHover({
        label:
          block.level && sectionByStart(part.outline, block.start)
            ? `Section · ${block.label}`
            : tagLabel(block.tag),
        top: above ? rect.top - 30 : rect.bottom + 6,
        left: Math.min(Math.max(8, rect.left), window.innerWidth - 220),
      })
    },
    [clearPreview]
  )

  const leave = useCallback(
    (index: number) => {
      if (previewRef.current?.part === index) clearPreview()
    },
    [clearPreview]
  )

  const resetExpandHistory = useCallback(() => {
    setExpandHistory((current) => (current.length === 0 ? current : []))
  }, [])

  const applyBlock = useCallback(
    (index: number, block: PartBlock, extend: boolean) => {
      const part = parts.current.get(index)
      if (!part) return

      const clicked = rangeForBlock(part.outline, block)
      const current = selectionRef.current
      const next = extend && current?.part === index ? unionRange(current, clicked) : clicked
      updateSelection({ part: index, ...next })
      setAnchor({ part: index, start: block.start, end: block.end })
      resetExpandHistory()
      clearPreview()
    },
    [clearPreview, resetExpandHistory, updateSelection]
  )

  const select = useCallback(
    (index: number, event: MouseEvent<HTMLElement>) => {
      const part = parts.current.get(index)
      if (!part) return
      const block = hoverBlock(part, event.target)
      if (!block) return
      const target = event.target
      if (target instanceof Element && target.closest('a, button')) event.preventDefault()
      applyBlock(index, block, event.shiftKey)
    },
    [applyBlock]
  )

  const key = useCallback(
    (index: number, event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      const part = parts.current.get(index)
      if (!part) return
      const block = hoverBlock(part, event.target)
      if (!block) return

      event.preventDefault()
      event.stopPropagation()
      applyBlock(index, block, event.shiftKey)
    },
    [applyBlock]
  )

  const exit = useCallback(() => {
    updateSelection(null)
    resetExpandHistory()
    clearPreview()
    onExit()
  }, [clearPreview, onExit, resetExpandHistory, updateSelection])

  useEffect(() => {
    if (!active) return
    const handler = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      exit()
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [active, exit])

  useEffect(() => {
    if (active) return
    for (const part of parts.current.values()) {
      paint(part, SELECTED, null)
      paint(part, PREVIEW, null)
    }
    previewRef.current = null
    selectionRef.current = null
    setSelection((value) => (value === null ? value : null))
    setAnchor((value) => (value === null ? value : null))
    setExpandHistory((value) => (value.length === 0 ? value : []))
    setHover((value) => (value === null ? value : null))
  }, [active])

  useEffect(() => {
    for (const part of parts.current.values()) paint(part, SELECTED, null)
    if (!selection) return
    paint(parts.current.get(selection.part), SELECTED, selection)
  }, [selection])

  const value = useMemo<SelectionContextValue>(
    () => ({ active, register, move, leave, select, key }),
    [active, key, leave, move, register, select]
  )

  const part = selection ? parts.current.get(selection.part) : undefined
  const path = part && selection ? sectionPath(part.outline, selection) : []
  const description =
    part && selection ? describeSelection(part.outline, part.blocks, selection) : ''
  const summary = description === path[path.length - 1]?.label ? '' : description
  const text = part && selection ? sliceSelection(part.source, selection) : ''
  const atWholePart = Boolean(part && selection && sameRange(part.outline, selection))

  const expand = () => {
    if (!part || !selection) return
    const next = expandRange(part.outline, selection)
    if (!next) return
    setExpandHistory((stack) => [...stack, selection])
    updateSelection({ part: selection.part, ...next })
  }

  const narrower =
    part && selection && anchor?.part === selection.part
      ? reduceRange(part.outline, selection, anchor)
      : null
  const canReduce = expandHistory.length > 0 || narrower !== null

  const reduce = () => {
    const previous = expandHistory[expandHistory.length - 1]
    if (previous) {
      setExpandHistory((stack) => stack.slice(0, -1))
      updateSelection(previous)
      return
    }
    if (selection && narrower) updateSelection({ part: selection.part, ...narrower })
  }

  const copy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Copied selection')
    } catch {
      toast.error('Could not copy the selection')
    }
  }

  const forward = () => {
    if (!text) return
    updateSelection(null)
    clearPreview()
    onForward(text)
  }

  const insert = () => {
    if (!text) return
    exit()
    onInsert(text)
  }

  return (
    <SelectionContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            {active && hover && !selection ? (
              <Text
                as="div"
                variant="caption"
                weight="medium"
                className="pointer-events-none fixed z-50 max-w-56 truncate rounded-popover border bg-popover px-2 py-1 text-popover-foreground shadow-md"
                style={{ top: hover.top, left: hover.left }}
              >
                {hover.label}
              </Text>
            ) : null}
          </>,
          document.body
        )}
      {active &&
        barSlot &&
        createPortal(
          <div className="shrink-0 border-b bg-primary/5 p-2 md:p-3">
            {/* Same rows with and without a selection, so picking a block never moves the thread. */}
            <section
              aria-label="Select part"
              className={cn(
                THREAD_COLUMN,
                'flex flex-col gap-1.5 rounded-popover border border-primary/30 bg-card p-2'
              )}
            >
              <div className="flex min-w-0 items-center gap-2">
                <Text
                  as="div"
                  variant="caption"
                  className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
                >
                  {!selection ? (
                    <Text
                      as="span"
                      variant="caption"
                      weight="medium"
                      className="flex min-w-0 items-center gap-2 px-1 py-0.5"
                    >
                      <CursorTextIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-primary"
                      />
                      <span className="truncate">Click an item, block, or section to select</span>
                    </Text>
                  ) : path.length > 0 ? (
                    path.map((node, index) => (
                      <span key={node.start} className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            updateSelection({
                              part: selection.part,
                              start: node.start,
                              end: node.end,
                            })
                            resetExpandHistory()
                          }}
                          className={cn(
                            'h-auto max-w-40 truncate rounded-control px-1.5 py-0.5 font-normal text-muted-foreground transition-colors',
                            sameRange(node, selection)
                              ? 'state-selected text-foreground hover:bg-none!'
                              : 'hover:state-hover hover:text-foreground'
                          )}
                          title={`Select ${node.label}`}
                        >
                          {node.label}
                        </Button>
                        {index < path.length - 1 ? (
                          <span className="text-muted-foreground/50">›</span>
                        ) : null}
                      </span>
                    ))
                  ) : (
                    <Text as="span" variant="inherit" weight="medium" className="truncate px-1.5">
                      {description || 'Selection'}
                    </Text>
                  )}
                </Text>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={exit}
                      aria-label="Close selection"
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Close selection (Esc)</TooltipContent>
                </Tooltip>
              </div>

              <Text as="div" variant="caption" className="min-w-0 px-1">
                {path.length > 0 && summary ? (
                  <span className="text-muted-foreground">{summary}</span>
                ) : null}
                <span className="text-muted-foreground">
                  {path.length > 0 && summary ? ' · ' : ''}
                  {selection ? `${text.length.toLocaleString()} chars` : 'Esc to cancel'}
                </span>
              </Text>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={reduce}
                    disabled={!canReduce}
                  >
                    <CaretDownIcon className="size-3" />
                    Reduce
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={expand}
                    disabled={!selection || atWholePart}
                  >
                    <CaretUpIcon className="size-3" />
                    Expand
                  </Button>
                </div>

                <div className="flex items-center gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={copy}
                        disabled={!text}
                        aria-label="Copy selection"
                      >
                        <CopyIcon className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Copy selection</TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={forward}
                        disabled={!text}
                        aria-label="Forward to a new thread"
                      >
                        <ArrowBendRightUpIcon className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Forward to a new thread</TooltipContent>
                  </Tooltip>

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        onClick={insert}
                        disabled={!text}
                        aria-label="Add to current composer"
                      >
                        <PlusIcon className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Add to current composer</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </section>
          </div>,
          barSlot
        )}
    </SelectionContext.Provider>
  )
}

export function useMarkdownSelection(): SelectionContextValue | null {
  return useContext(SelectionContext)
}
