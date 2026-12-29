import { useState } from 'react'
import {
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import type { HarnessTargetChoice } from '../lib/harness-pairing.ts'
import { Text } from '@clara/ui/components/typography'

type TargetGroup = HarnessTargetChoice['group']

const GROUPS: Array<{ id: TargetGroup; label: string }> = [
  { id: 'local', label: 'Local' },
  { id: 'remote', label: 'Remote' },
]

/** One filterable, fixed-height selector for where the adapter will run. */
export function HarnessTargetPicker({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: HarnessTargetChoice[]
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<TargetGroup>>(() => new Set())
  const needle = query.trim().toLowerCase()
  const filtering = needle.length > 0

  const matches = (option: HarnessTargetChoice) =>
    !needle ||
    option.label.toLowerCase().includes(needle) ||
    (option.description?.toLowerCase().includes(needle) ?? false)

  const toggle = (group: TargetGroup) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })
  }

  return (
    <div className="overflow-hidden rounded-popover border border-border">
      <div className="relative border-b border-border p-2">
        <MagnifyingGlassIcon
          className="pointer-events-none absolute top-1/2 left-5 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter targets…"
          aria-label="Filter targets"
          disabled={disabled}
          className="h-8 pr-8 pl-8"
        />
        {query ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setQuery('')}
            aria-label="Clear target filter"
            className="absolute top-1/2 right-3 size-6 -translate-y-1/2"
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="h-64 overflow-y-auto p-1.5">
        {GROUPS.map((group) => {
          const groupOptions = options.filter(
            (option) => option.group === group.id && matches(option)
          )
          if (groupOptions.length === 0) return null
          const open = filtering || !collapsed.has(group.id)
          return (
            <section key={group.id} aria-label={group.label}>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => toggle(group.id)}
                aria-expanded={open}
                disabled={filtering}
                className="flex h-auto w-full cursor-pointer items-center justify-start gap-1.5 rounded-control px-2 py-1.5 text-left font-semibold tracking-wide text-muted-foreground uppercase hover:state-hover active:translate-y-0 disabled:pointer-events-auto disabled:cursor-default disabled:opacity-100"
              >
                {open ? (
                  <CaretDownIcon className="size-3" aria-hidden="true" />
                ) : (
                  <CaretRightIcon className="size-3" aria-hidden="true" />
                )}
                {group.label}
              </Button>
              {open ? (
                <div
                  role="radiogroup"
                  aria-label={`${group.label} targets`}
                  className="space-y-0.5"
                >
                  {groupOptions.map((option) => {
                    const active = option.id === value
                    return (
                      <Button
                        key={option.id}
                        type="button"
                        variant="ghost"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled}
                        onClick={() => onChange(option.id)}
                        className={`flex h-auto w-full cursor-pointer items-center justify-start gap-2 rounded-control px-2 py-2 text-left font-normal transition active:translate-y-0 disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-100 ${
                          active ? 'state-selected text-foreground' : 'hover:state-hover'
                        }`}
                      >
                        <span
                          className={`flex size-3.5 shrink-0 items-center justify-center rounded-full border ${
                            active ? 'border-primary bg-primary' : 'border-muted-foreground/50'
                          }`}
                          aria-hidden="true"
                        >
                          {active ? (
                            <CheckIcon className="size-2.5 text-primary-foreground" />
                          ) : null}
                        </span>
                        <span className="min-w-0">
                          <Text
                            as="span"
                            variant="caption"
                            weight="medium"
                            className="block truncate"
                          >
                            {option.label}
                          </Text>
                          {option.description ? (
                            <Text as="span" variant="micro" tone="muted" className="block truncate">
                              {option.description}
                            </Text>
                          ) : null}
                        </span>
                      </Button>
                    )
                  })}
                </div>
              ) : null}
            </section>
          )
        })}
        {options.filter(matches).length === 0 ? (
          <Text variant="caption" tone="muted" className="px-2 py-6 text-center">
            No targets match “{query.trim()}”.
          </Text>
        ) : null}
      </div>
    </div>
  )
}
