import { CaretDownIcon, FunnelIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import {
  CASE_STATUS_OPTIONS,
  caseStatusFilterLabel,
  hasCaseStatus,
  isAllCaseStatuses,
  toggleCaseStatus,
  type CaseStatusFilter,
} from '@/lib/case-status-filter'

/** The Cases status filter. Cases are always scoped to the active Space. */
export function CaseFilters({
  status,
  onStatusChange,
}: {
  status: CaseStatusFilter
  onStatusChange: (value: CaseStatusFilter) => void
}) {
  const all = isAllCaseStatuses(status)

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" aria-label="Filter Cases by status">
            <FunnelIcon className="size-3.5" />
            <span className="max-w-[12rem] truncate">{caseStatusFilterLabel(status)}</span>
            <CaretDownIcon className="size-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-48">
          <DropdownMenuLabel>Status</DropdownMenuLabel>
          {CASE_STATUS_OPTIONS.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={hasCaseStatus(status, option.value)}
              onCheckedChange={() => onStatusChange(toggleCaseStatus(status, option.value))}
              onSelect={(event) => event.preventDefault()}
            >
              {option.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={all} onSelect={() => onStatusChange([])}>
            Show all statuses
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
