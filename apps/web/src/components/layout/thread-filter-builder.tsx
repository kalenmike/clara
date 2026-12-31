import { useId, useMemo, useState } from 'react'
import type {
  ClaraCaseSummary,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpaceDevice,
} from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { ThreadFilterConditionRow } from '@/components/layout/thread-filter-condition-row'
import {
  buildThreadFilterOptions,
  createThreadFilterCondition,
  createThreadFilterGroup,
  type ThreadFilter,
  type ThreadFilterCondition,
  type ThreadFilterGroup,
  type ThreadFilterMatch,
} from '@/features/threads/thread-filter'

const GROUP_MATCH_LABELS: Record<ThreadFilterMatch, string> = {
  all: 'Match all',
  any: 'Match any',
}

function groupConditions(group: ThreadFilterGroup): ThreadFilterCondition[] {
  return group.children.filter(
    (child): child is ThreadFilterCondition => child.type === 'condition'
  )
}

function replaceGroup(
  filter: ThreadFilter,
  groupID: string,
  update: (group: ThreadFilterGroup) => ThreadFilterGroup
): ThreadFilter {
  return {
    ...filter,
    children: filter.children.map((child) =>
      child.type === 'group' && child.id === groupID ? update(child) : child
    ),
  }
}

function sameMatch(value: string): ThreadFilterMatch {
  return value === 'any' ? 'any' : 'all'
}

export function ThreadFilterBuilder({
  filter,
  onChange,
  projects,
  locations,
  devices,
  cases,
  groupByProject,
  onGroupByProjectChange,
  portalContainer = null,
}: {
  filter: ThreadFilter
  onChange: (next: ThreadFilter) => void
  projects: readonly ClaraProject[]
  locations: readonly ClaraProjectLocation[]
  devices: readonly ClaraSpaceDevice[]
  cases: readonly ClaraCaseSummary[]
  groupByProject: boolean
  onGroupByProjectChange: (next: boolean) => void
  portalContainer?: HTMLElement | null
}) {
  const groupByProjectID = useId()
  const [openValueID, setOpenValueID] = useState<string | null>(null)
  const options = useMemo(
    () => buildThreadFilterOptions({ projects, locations, devices, cases }),
    [projects, locations, devices, cases]
  )
  const groups = filter.children.filter(
    (child): child is ThreadFilterGroup => child.type === 'group'
  )

  const addGroup = () => {
    onChange({
      ...filter,
      children: [
        ...filter.children,
        createThreadFilterGroup({
          children: [createThreadFilterCondition()],
        }),
      ],
    })
  }

  const removeGroup = (groupID: string) => {
    onChange({
      ...filter,
      children: filter.children.filter((child) => child.type !== 'group' || child.id !== groupID),
    })
  }

  return (
    <div className="min-w-0 space-y-3">
      {groups.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-popover border border-border bg-muted/30 px-3 py-2">
          <Text as="span" variant="caption" weight="medium">
            Show threads that match
          </Text>
          <Select
            value={filter.match}
            onValueChange={(value) => onChange({ ...filter, match: sameMatch(value) })}
          >
            <SelectTrigger size="sm" aria-label="Match groups">
              <SelectValue>{filter.match === 'all' ? 'all' : 'any'}</SelectValue>
            </SelectTrigger>
            <SelectContent container={portalContainer ?? undefined} position="popper" align="start">
              <SelectItem value="all">all</SelectItem>
              <SelectItem value="any">any</SelectItem>
            </SelectContent>
          </Select>
          <Text as="span" variant="caption" weight="medium">
            of these groups
          </Text>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="rounded-popover border border-dashed border-border p-4 text-center">
          <Text variant="caption" tone="muted">
            No groups yet. Add a group to filter threads.
          </Text>
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group, groupIndex) => {
            const conditions = groupConditions(group)
            return (
              <section
                key={group.id}
                className="min-w-0 space-y-3 rounded-popover border border-border bg-muted/30 p-3"
                aria-label={`Group ${groupIndex + 1}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Text as="span" variant="caption" weight="semibold">
                    Group {groupIndex + 1}
                  </Text>
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={group.match}
                      onValueChange={(value) =>
                        onChange(
                          replaceGroup(filter, group.id, (current) => ({
                            ...current,
                            match: sameMatch(value),
                          }))
                        )
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label={`Match conditions in group ${groupIndex + 1}`}
                      >
                        <SelectValue>{GROUP_MATCH_LABELS[group.match]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent
                        container={portalContainer ?? undefined}
                        position="popper"
                        align="start"
                      >
                        <SelectItem value="all">Match all</SelectItem>
                        <SelectItem value="any">Match any</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0 text-muted-foreground hover:text-destructive max-md:size-9"
                      aria-label={`Remove group ${groupIndex + 1}`}
                      title="Remove group"
                      onClick={() => removeGroup(group.id)}
                    >
                      <TrashIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
                <Text variant="caption" tone="muted">
                  {group.match === 'all'
                    ? 'Conditions in this group combine with AND — all must match.'
                    : 'Conditions in this group combine with OR — at least one must match.'}
                </Text>

                {conditions.length === 0 ? (
                  <Text variant="caption" tone="muted">
                    No conditions in this group yet.
                  </Text>
                ) : (
                  <div className="space-y-2">
                    {conditions.map((condition, conditionIndex) => (
                      <ThreadFilterConditionRow
                        key={condition.id}
                        condition={condition}
                        groupIndex={groupIndex}
                        conditionIndex={conditionIndex}
                        options={options[condition.field]}
                        portalContainer={portalContainer}
                        valuePanelOpen={openValueID === condition.id}
                        onToggleValuePanel={() =>
                          setOpenValueID((current) =>
                            current === condition.id ? null : condition.id
                          )
                        }
                        onChange={(next) =>
                          onChange(
                            replaceGroup(filter, group.id, (current) => ({
                              ...current,
                              children: current.children.map((child) =>
                                child.id === condition.id ? next : child
                              ),
                            }))
                          )
                        }
                        onRemove={() => {
                          setOpenValueID((current) => (current === condition.id ? null : current))
                          onChange(
                            replaceGroup(filter, group.id, (current) => ({
                              ...current,
                              children: current.children.filter(
                                (child) => child.id !== condition.id
                              ),
                            }))
                          )
                        }}
                      />
                    ))}
                  </div>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onChange(
                      replaceGroup(filter, group.id, (current) => ({
                        ...current,
                        children: [...current.children, createThreadFilterCondition()],
                      }))
                    )
                  }
                >
                  <PlusIcon className="size-3.5" />
                  Add condition
                </Button>
              </section>
            )
          })}
        </div>
      )}

      <Button type="button" variant="outline" size="sm" onClick={addGroup}>
        <PlusIcon className="size-3.5" />
        Add group
      </Button>

      <div className="flex items-center justify-between gap-3 rounded-popover border border-border bg-muted/30 p-3">
        <div className="min-w-0">
          <Label htmlFor={groupByProjectID} className="font-normal">
            Group by project
          </Label>
          <Text variant="caption" tone="muted">
            Split the thread list into project sections.
          </Text>
        </div>
        <Switch
          id={groupByProjectID}
          checked={groupByProject}
          onCheckedChange={onGroupByProjectChange}
          aria-label="Group threads by project"
        />
      </div>
    </div>
  )
}
