import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  CubeIcon,
  CaretDownIcon,
  CaretRightIcon,
  TreeStructureIcon,
  SidebarSimpleIcon,
  PathIcon,
  FlowArrowIcon,
  WrenchIcon,
} from '@phosphor-icons/react'
import { ScrollArea } from '@clara/ui/components/scroll-area'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { buildPipelineTree, type PipelineLeaf } from '../lib/pipelines'
import type { PackageEntryInfo, TargetInfo } from '../types'

export function PipelineTree({
  packages,
  targets,
  selected,
  onSelect,
  collapsed,
  onToggle,
}: {
  packages: PackageEntryInfo[]
  targets: TargetInfo[]
  selected: string
  onSelect: (ref: string) => void
  collapsed: boolean
  onToggle: () => void
}) {
  const tree = useMemo(() => buildPipelineTree(packages, targets), [packages, targets])
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['ns:root', 'ns:std']))

  useEffect(() => {
    const keys = new Set<string>()
    for (const namespace of tree) {
      for (const pkg of namespace.packages) {
        if (
          pkg.entry?.ref === selected ||
          pkg.pipelines.some((leaf) => leaf.ref === selected) ||
          pkg.wrappers.some((leaf) => leaf.ref === selected)
        ) {
          keys.add(`ns:${namespace.id}`)
          keys.add(`pkg:${namespace.id}:${pkg.id}`)
        }
      }
    }
    if (!keys.size) return
    setExpanded((current) => {
      const next = new Set(current)
      let changed = false
      for (const key of keys) {
        if (!next.has(key)) {
          next.add(key)
          changed = true
        }
      }
      return changed ? next : current
    })
  }, [selected, tree])

  const toggle = (key: string): void => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <aside
      className={cn(
        'flex h-full min-h-0 shrink-0 flex-col border-r bg-card transition-[width] duration-150',
        collapsed ? 'w-11' : 'w-64'
      )}
      aria-label="Pipelines"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="grid place-items-center rounded-control text-muted-foreground hover:state-hover hover:text-foreground"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand pipeline tree' : 'Collapse pipeline tree'}
          title={collapsed ? 'Expand pipelines' : 'Collapse pipelines'}
        >
          {collapsed ? (
            <SidebarSimpleIcon className="size-4" />
          ) : (
            <SidebarSimpleIcon className="size-4" />
          )}
        </Button>
        {!collapsed ? (
          <div className="min-w-0">
            <Text as="div" variant="caption" tone="muted" weight="semibold" overline>
              Pipelines
            </Text>
          </div>
        ) : null}
      </div>

      {collapsed ? (
        <div className="flex flex-1 items-start justify-center pt-3">
          <TreeStructureIcon className="size-4 text-muted-foreground" aria-hidden="true" />
        </div>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-0.5 p-2">
            {tree.map((namespace) => {
              const namespaceKey = `ns:${namespace.id}`
              const namespaceOpen = expanded.has(namespaceKey)
              return (
                <div key={namespace.id}>
                  <TreeRow
                    depth={0}
                    open={namespaceOpen}
                    icon={<TreeStructureIcon className="size-3.5" />}
                    label={namespace.label}
                    onClick={() => toggle(namespaceKey)}
                  />
                  {namespaceOpen
                    ? namespace.packages.map((pkg) => {
                        const packageKey = `pkg:${namespace.id}:${pkg.id}`
                        const packageOpen = expanded.has(packageKey)
                        return (
                          <div key={pkg.id}>
                            <TreeRow
                              depth={1}
                              open={packageOpen}
                              icon={<CubeIcon className="size-3.5" />}
                              label={pkg.alias ?? pkg.id}
                              hint={pkg.disabled ? 'no pipelines' : undefined}
                              muted={pkg.disabled}
                              onClick={() => toggle(packageKey)}
                            />
                            {packageOpen ? (
                              <div className="space-y-0.5">
                                {pkg.entry ? (
                                  <LeafRow
                                    depth={2}
                                    leaf={pkg.entry}
                                    selected={selected === pkg.entry.ref}
                                    onSelect={onSelect}
                                  />
                                ) : null}
                                {pkg.pipelines.map((leaf) => (
                                  <LeafRow
                                    key={leaf.ref}
                                    depth={2}
                                    leaf={leaf}
                                    selected={selected === leaf.ref}
                                    onSelect={onSelect}
                                  />
                                ))}
                                {pkg.wrappers.map((leaf) => (
                                  <LeafRow
                                    key={leaf.ref}
                                    depth={2}
                                    leaf={leaf}
                                    selected={selected === leaf.ref}
                                    onSelect={onSelect}
                                  />
                                ))}
                              </div>
                            ) : null}
                          </div>
                        )
                      })
                    : null}
                </div>
              )
            })}
          </div>
        </ScrollArea>
      )}
    </aside>
  )
}

function TreeRow({
  depth,
  open,
  icon,
  label,
  hint,
  muted,
  onClick,
}: {
  depth: number
  open: boolean
  icon: ReactNode
  label: string
  hint?: string
  muted?: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className={cn(
        'flex h-auto w-full items-center justify-start gap-1.5 rounded-control py-1.5 pr-2 text-left font-normal hover:state-hover',
        muted ? 'text-muted-foreground' : 'text-foreground'
      )}
      style={{ paddingLeft: `${(6 + depth * 14) / 16}rem` }}
      onClick={onClick}
      aria-expanded={open}
    >
      {open ? (
        <CaretDownIcon className="size-3 shrink-0 text-muted-foreground" />
      ) : (
        <CaretRightIcon className="size-3 shrink-0 text-muted-foreground" />
      )}
      <span className="text-muted-foreground">{icon}</span>
      <Text as="span" variant="inherit" weight="medium" className="min-w-0 flex-1 truncate">
        {label}
      </Text>
      {hint ? (
        <Text as="span" variant="micro" tone="muted" className="shrink-0">
          {hint}
        </Text>
      ) : null}
    </Button>
  )
}

function LeafRow({
  depth,
  leaf,
  selected,
  onSelect,
}: {
  depth: number
  leaf: PipelineLeaf
  selected: boolean
  onSelect: (ref: string) => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className={cn(
        'flex h-auto w-full items-center justify-start gap-1.5 rounded-control py-1.5 pr-2 text-left font-normal',
        selected
          ? 'state-selected text-foreground'
          : 'text-muted-foreground hover:state-hover hover:text-foreground'
      )}
      style={{ paddingLeft: `${(6 + depth * 14 + 12) / 16}rem` }}
      onClick={() => onSelect(leaf.ref)}
      title={leaf.description ?? leaf.name}
    >
      {leaf.kind === 'entry' ? (
        <PathIcon className="size-3.5 shrink-0" />
      ) : leaf.kind === 'wrapper' ? (
        <WrenchIcon className="size-3.5 shrink-0 text-amber-500" />
      ) : (
        <FlowArrowIcon className="size-3.5 shrink-0" />
      )}
      <Text as="span" variant="inherit" weight="medium" className="shrink-0 text-foreground/90">
        {leaf.id}
      </Text>
      {leaf.kind === 'entry' ? null : (
        <Text as="span" variant="caption" className="min-w-0 truncate">
          {leaf.name}
        </Text>
      )}
    </Button>
  )
}
