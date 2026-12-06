import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { CASE_STATUS_FILTERS, type CaseStatusFilter } from '@/features/cases/case-presentation'

/** The Cases status filter. Cases are always scoped to the active Space. */
export function CaseFilters({
  status,
  onStatusChange,
}: {
  status: CaseStatusFilter
  onStatusChange: (value: CaseStatusFilter) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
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
