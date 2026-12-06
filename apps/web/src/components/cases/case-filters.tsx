import type { ClaraSpace } from '@clara/api-contract'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { CASE_STATUS_FILTERS, type CaseStatusFilter } from '@/features/cases/case-presentation'
import { spaceLabel } from '@/features/spaces/space-list'

export const ALL_SPACES = 'all'

export function CaseFilters({
  spaces,
  spaceValue,
  status,
  onSpaceChange,
  onStatusChange,
}: {
  spaces: readonly ClaraSpace[]
  spaceValue: string
  status: CaseStatusFilter
  onSpaceChange: (value: string) => void
  onStatusChange: (value: CaseStatusFilter) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={spaceValue} onValueChange={onSpaceChange}>
        <SelectTrigger size="sm" aria-label="Filter Cases by space">
          <SelectValue placeholder="All spaces" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_SPACES}>All spaces</SelectItem>
          {spaces.map((space) => (
            <SelectItem key={space.id} value={space.id}>
              {spaceLabel(space)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={status}
        onValueChange={(value) => {
          const next = CASE_STATUS_FILTERS.find((item) => item.value === value)
          if (next) onStatusChange(next.value)
        }}
      >
        <SelectTrigger size="sm" aria-label="Filter Cases by status">
          <SelectValue placeholder="All statuses" />
        </SelectTrigger>
        <SelectContent>
          {CASE_STATUS_FILTERS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
