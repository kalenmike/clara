import { useMemo, useState } from 'react'
import type {
  ClaraCaseSummary,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpaceDevice,
} from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { FunnelIcon } from '@phosphor-icons/react'
import { ThreadFilterBuilder } from '@/components/layout/thread-filter-builder'
import { useCases } from '@/features/cases/use-cases'
import {
  createThreadFilterCondition,
  createThreadFilterGroup,
  emptyThreadFilter,
  threadFilterConditionCount,
  threadFilterIsEmpty,
  threadFilterIsValid,
  type ThreadFilter,
  type ThreadFilterCondition,
  type ThreadFilterGroup,
  type ThreadFilterNode,
} from '@/features/threads/thread-filter'

function flattenConditions(node: ThreadFilterNode, conditions: ThreadFilterCondition[]): void {
  if (node.type === 'condition') {
    conditions.push(node)
    return
  }
  for (const child of node.children) flattenConditions(child, conditions)
}

function normalizeRoot(filter: ThreadFilter): ThreadFilter {
  const groups: ThreadFilterGroup[] = []
  for (const child of filter.children) {
    if (child.type === 'group') {
      const conditions: ThreadFilterCondition[] = []
      flattenConditions(child, conditions)
      groups.push({ ...child, children: conditions })
    } else {
      groups.push(createThreadFilterGroup({ children: [child] }))
    }
  }
  return { ...filter, children: groups }
}

/**
 * Start an editing draft from a stored filter. The editor has two levels: the
 * root holds groups, and each group holds conditions. An empty filter opens
 * with one group and one blank condition so Add condition works immediately.
 */
function threadFilterDraft(filter: ThreadFilter | null): ThreadFilter {
  const normalized = filter ? normalizeRoot(filter) : null
  if (!normalized || threadFilterConditionCount(normalized) === 0) {
    const base = normalized ?? emptyThreadFilter()
    return {
      ...base,
      children: [
        createThreadFilterGroup({
          children: [createThreadFilterCondition()],
        }),
      ],
    }
  }
  return normalized
}

function mergeCases(
  ...lists: ReadonlyArray<readonly ClaraCaseSummary[] | undefined>
): ClaraCaseSummary[] {
  const seen = new Set<string>()
  const merged: ClaraCaseSummary[] = []
  for (const list of lists) {
    for (const item of list ?? []) {
      if (seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

function validationHint(filter: ThreadFilter): string | null {
  let emptyGroup = false
  let missingValues = false
  for (const node of filter.children) {
    if (node.type !== 'group') continue
    const conditions = node.children.filter(
      (child): child is ThreadFilterCondition => child.type === 'condition'
    )
    if (conditions.length === 0) emptyGroup = true
    for (const condition of conditions) {
      if (
        (condition.operator === 'in' || condition.operator === 'not-in') &&
        condition.values.length === 0
      ) {
        missingValues = true
      }
    }
  }
  if (emptyGroup && missingValues) {
    return 'Choose at least one value for each condition and add a condition to every group.'
  }
  if (emptyGroup) return 'Add a condition to every group, or remove empty groups.'
  if (missingValues) return 'Choose at least one value for each condition to apply.'
  return null
}

type ThreadFilterDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  spaceID: string | null
  filter: ThreadFilter | null
  groupByProject: boolean
  projects: readonly ClaraProject[]
  locations: readonly ClaraProjectLocation[]
  devices: readonly ClaraSpaceDevice[]
  onApply: (filter: ThreadFilter | null) => void
  onGroupByProjectChange: (next: boolean) => void
}

type ThreadFilterDialogBodyProps = {
  filter: ThreadFilter | null
  projects: readonly ClaraProject[]
  locations: readonly ClaraProjectLocation[]
  devices: readonly ClaraSpaceDevice[]
  cases: readonly ClaraCaseSummary[]
  casesLoading: boolean
  casesError: boolean
  groupByProject: boolean
  portalContainer: HTMLElement | null
  onApply: (filter: ThreadFilter | null) => void
  onGroupByProjectChange: (next: boolean) => void
  onCancel: () => void
}

/** Mounted only while the dialog is open, so every opening starts a fresh draft. */
function ThreadFilterDialogBody({
  filter,
  projects,
  locations,
  devices,
  cases,
  casesLoading,
  casesError,
  groupByProject,
  portalContainer,
  onApply,
  onGroupByProjectChange,
  onCancel,
}: ThreadFilterDialogBodyProps) {
  const [draft, setDraft] = useState<ThreadFilter>(() => threadFilterDraft(filter))
  const [groupByProjectDraft, setGroupByProjectDraft] = useState(groupByProject)
  const canApply = !threadFilterIsEmpty(draft) && threadFilterIsValid(draft)
  const hint = validationHint(draft)

  const apply = () => {
    if (!canApply) return
    onApply(draft)
    onGroupByProjectChange(groupByProjectDraft)
    onCancel()
  }

  const clear = () => {
    onApply(null)
    onCancel()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 pr-8">
          <FunnelIcon className="size-4" />
          Thread filter
        </DialogTitle>
        <DialogDescription>
          Combine groups and conditions to narrow the thread list. Each group matches all or any of
          its conditions.
        </DialogDescription>
      </DialogHeader>

      <ThreadFilterBuilder
        filter={draft}
        onChange={setDraft}
        projects={projects}
        locations={locations}
        devices={devices}
        cases={cases}
        groupByProject={groupByProjectDraft}
        onGroupByProjectChange={setGroupByProjectDraft}
        portalContainer={portalContainer}
      />

      {casesError ? (
        <Text variant="caption" tone="muted" role="status">
          Could not load Cases. You can still filter by project, harness, and device.
        </Text>
      ) : casesLoading ? (
        <Text variant="caption" tone="muted" role="status">
          Loading Cases…
        </Text>
      ) : null}

      {hint ? (
        <Text variant="caption" tone="muted" role="status">
          {hint}
        </Text>
      ) : null}

      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="ghost" onClick={clear}>
          Clear filter
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" onClick={apply} disabled={!canApply}>
            Apply filter
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

export function ThreadFilterDialog({
  open,
  onOpenChange,
  spaceID,
  filter,
  groupByProject,
  projects,
  locations,
  devices,
  onApply,
  onGroupByProjectChange,
}: ThreadFilterDialogProps) {
  const openCases = useCases(spaceID, 'open', open)
  const closedCases = useCases(spaceID, 'closed', open)
  const cases = useMemo(
    () => mergeCases(openCases.data?.data, closedCases.data?.data),
    [openCases.data, closedCases.data]
  )
  const casesLoading = openCases.isLoading || closedCases.isLoading
  const casesError = openCases.isError || closedCases.isError
  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent ref={setContentElement} className="max-h-[85dvh] sm:max-w-xl">
        {open && (
          <ThreadFilterDialogBody
            filter={filter}
            projects={projects}
            locations={locations}
            devices={devices}
            cases={cases}
            casesLoading={casesLoading}
            casesError={casesError}
            groupByProject={groupByProject}
            portalContainer={contentElement}
            onApply={onApply}
            onGroupByProjectChange={onGroupByProjectChange}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
