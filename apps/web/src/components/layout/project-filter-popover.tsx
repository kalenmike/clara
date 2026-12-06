import { FunnelIcon } from '@phosphor-icons/react'
import type { ClaraProject } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Label } from '@clara/ui/components/label'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@clara/ui/components/popover'
import { cn } from '@clara/ui/lib/utils'
import { projectLabel } from '@/features/projects/project-locations'
import {
  isProjectChecked,
  toggleProjectFilter,
  type ProjectFilter,
} from '@/features/spaces/project-filter'

function ProjectFilterRow({
  project,
  checked,
  locked,
  onToggle,
}: {
  project: ClaraProject
  checked: boolean
  locked: boolean
  onToggle: () => void
}) {
  const optionID = `project-filter-${project.id}`
  return (
    <Label
      htmlFor={optionID}
      className={cn(
        'flex items-start gap-3 rounded-md px-2 py-2 font-normal',
        locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-accent'
      )}
    >
      <Checkbox
        id={optionID}
        checked={checked}
        disabled={locked}
        onCheckedChange={onToggle}
        className="mt-0.5"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{projectLabel(project)}</span>
        <span className="block truncate text-xs text-muted-foreground">{project.canonical}</span>
      </span>
    </Label>
  )
}

export function ProjectFilterPopover({
  projects,
  filter,
  onChange,
  disabled = false,
}: {
  projects: readonly ClaraProject[]
  filter: ProjectFilter
  onChange: (next: ProjectFilter) => void
  disabled?: boolean
}) {
  const projectIDs = projects.map((project) => project.id)
  const checkedCount = projects.filter((project) => isProjectChecked(filter, project.id)).length
  const noProjects = projects.length === 0

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative size-8 shrink-0 max-md:size-11"
          aria-label="Filter projects"
          title="Filter projects"
          disabled={disabled || noProjects}
        >
          <FunnelIcon className="size-5 md:size-4" />
          {filter !== null && (
            <span aria-hidden className="absolute right-1 top-1 size-1.5 rounded-full bg-primary" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <PopoverHeader>
          <PopoverTitle>Filter projects</PopoverTitle>
          <PopoverDescription>Show threads from the projects you choose.</PopoverDescription>
        </PopoverHeader>
        {noProjects ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            No projects in this space.
          </p>
        ) : (
          <>
            <div className="-mx-1 max-h-72 overflow-y-auto px-1">
              {projects.map((project) => {
                const checked = isProjectChecked(filter, project.id)
                // Keep the last checked project visible; the toggle guards it too.
                const locked = checked && checkedCount <= 1
                return (
                  <ProjectFilterRow
                    key={project.id}
                    project={project}
                    checked={checked}
                    locked={locked}
                    onToggle={() => onChange(toggleProjectFilter(filter, projectIDs, project.id))}
                  />
                )
              })}
            </div>
            {filter !== null && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onClick={() => onChange(null)}
              >
                Show all projects
              </Button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
