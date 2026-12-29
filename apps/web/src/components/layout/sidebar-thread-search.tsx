import type { Ref } from 'react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { cn } from '@clara/ui/lib/utils'
import { MagnifyingGlassIcon, SpinnerIcon, XIcon } from '@phosphor-icons/react'
import {
  useThreadSearchReveal,
  type ThreadSearchRevealHandle,
} from '@/features/threads/use-thread-search-reveal'

export type SidebarThreadSearchHandle = ThreadSearchRevealHandle

type SearchFieldProps = {
  open: boolean
  value: string
  inputId: string
  inputRef: Ref<HTMLInputElement>
  onChange: (value: string) => void
  onClear: () => void
}

function SearchField({ open, value, inputId, inputRef, onChange, onClear }: SearchFieldProps) {
  return (
    <>
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0.5 h-10 rounded-lg border border-input bg-transparent transition-opacity duration-150 group-focus-within:border-ring group-focus-within:ring-2 group-focus-within:ring-ring/50 group-focus-within:ring-inset motion-reduce:transition-none md:top-0 md:h-8 dark:bg-input/30',
          open ? 'opacity-100' : 'opacity-0'
        )}
      />
      <div aria-hidden={!open} inert={!open} className="relative w-full">
        <Input
          ref={inputRef}
          id={inputId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search threads"
          aria-label="Search threads"
          autoComplete="off"
          spellCheck={false}
          className="h-10 rounded-lg border-0 bg-transparent pr-11 pl-11 text-base focus-visible:border-transparent focus-visible:ring-0 md:h-8 md:pr-8 md:pl-8 md:text-xs dark:bg-transparent"
        />
        {value.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClear}
            aria-label="Clear search"
            className="absolute top-1/2 right-0 flex size-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-none! hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none md:size-8"
          >
            <XIcon className="size-4 md:size-3.5" />
          </Button>
        )}
      </div>
    </>
  )
}

type SearchTriggerProps = {
  open: boolean
  pending: boolean
  inputId: string
  buttonRef: Ref<HTMLButtonElement>
  onClick: () => void
}

function SearchTrigger({ open, pending, inputId, buttonRef, onClick }: SearchTriggerProps) {
  return (
    <Button
      ref={buttonRef}
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Search threads"
      aria-expanded={open}
      aria-controls={inputId}
      tabIndex={open ? -1 : 0}
      onClick={onClick}
      className={cn(
        'absolute top-1/2 left-0 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-none! hover:text-foreground aria-expanded:bg-none! focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset focus-visible:outline-none md:size-8',
        open && 'pointer-events-none'
      )}
    >
      {pending ? (
        <SpinnerIcon className="size-4 animate-spin motion-reduce:animate-none md:size-3.5" />
      ) : (
        <MagnifyingGlassIcon className="size-5 md:size-4" />
      )}
    </Button>
  )
}

/**
 * Thread search that rests as an icon beside the project filter. The track keeps
 * its width and slides across a clipped viewport, so opening and clearing only
 * animate transform and opacity.
 */
export function SidebarThreadSearch({
  ref,
  value,
  pending,
  onChange,
}: {
  ref?: Ref<SidebarThreadSearchHandle>
  value: string
  pending: boolean
  onChange: (value: string) => void
}) {
  const {
    open,
    inputId,
    rootRef,
    triggerRef,
    inputRef,
    clear,
    handleBlur,
    handleChange,
    handleKeyDown,
    handleTrigger,
  } = useThreadSearchReveal({ ref, value, onChange })

  return (
    <div
      ref={rootRef}
      data-search-open={open}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className="relative min-w-0 flex-1 overflow-hidden"
    >
      <div
        className={cn(
          'group relative flex h-11 w-full items-center transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none md:h-8',
          open
            ? 'translate-x-0'
            : 'translate-x-[calc(100%-2.75rem)] md:translate-x-[calc(100%-2rem)]'
        )}
      >
        <SearchField
          open={open}
          value={value}
          inputId={inputId}
          inputRef={inputRef}
          onChange={handleChange}
          onClear={clear}
        />
        <SearchTrigger
          open={open}
          pending={pending}
          inputId={inputId}
          buttonRef={triggerRef}
          onClick={handleTrigger}
        />
      </div>
    </div>
  )
}
