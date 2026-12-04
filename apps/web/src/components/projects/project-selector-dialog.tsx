import { useEffect, useMemo, useState } from 'react'
import { FolderPlus, Search } from 'lucide-react'
import type { ClaraProject } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { cn } from '@clara/ui/lib/utils'
import { ProjectAvatar } from '@/components/projects/project-avatar'
import { projectLabel, projectWorkspaceSummary } from '@/features/projects/project-list'
import { ACTIVE_PROJECT_LIMIT } from '@/lib/storage'

/**
 * Pick the projects kept in the sidebar. The open project cannot be removed
 * from here; switching to another project is how the view changes.
 */
export function ProjectSelectorDialog({
  open,
  onOpenChange,
  projects,
  selectedIDs,
  activeProjectID,
  loading = false,
  onToggle,
  onNewProject,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: readonly ClaraProject[]
  selectedIDs: readonly string[]
  activeProjectID: string | null
  loading?: boolean
  onToggle: (projectID: string) => void
  onNewProject: () => void
}) {
  const [search, setSearch] = useState('')
  const selected = useMemo(() => new Set(selectedIDs), [selectedIDs])
  const full = selectedIDs.length >= ACTIVE_PROJECT_LIMIT
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return projects
    return projects.filter((project) => {
      const label = projectLabel(project).toLowerCase()
      const workspace = projectWorkspaceSummary(project).toLowerCase()
      return label.includes(query) || workspace.includes(query)
    })
  }, [projects, search])

  useEffect(() => {
    if (!open) setSearch('')
  }, [open])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Projects</DialogTitle>
          <DialogDescription>
            Keep up to {ACTIVE_PROJECT_LIMIT} projects in the sidebar. The project you are viewing
            always stays selected.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            className="pl-9"
          />
        </div>

        {full && (
          <p className="-mt-2 text-xs text-muted-foreground">
            {ACTIVE_PROJECT_LIMIT} projects selected. Remove one to add another.
          </p>
        )}

        <div className="-mx-1 max-h-[min(55vh,22rem)] overflow-y-auto px-1">
          {loading && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">Loading projects…</p>
          )}
          {!loading && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              {projects.length === 0 ? 'No projects yet.' : 'No projects match your search.'}
            </p>
          )}
          {!loading &&
            filtered.map((project) => {
              const isActive = project.id === activeProjectID
              const checked = selected.has(project.id)
              const disabled = isActive || (!checked && full)
              const optionID = `project-option-${project.id}`
              return (
                <label
                  key={project.id}
                  htmlFor={optionID}
                  className={cn(
                    'flex items-center gap-3 rounded-md px-2 py-2',
                    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-accent'
                  )}
                >
                  <Checkbox
                    id={optionID}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => onToggle(project.id)}
                  />
                  <ProjectAvatar project={project} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{projectLabel(project)}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {projectWorkspaceSummary(project)}
                    </span>
                  </span>
                  {isActive && <Badge variant="secondary">Current</Badge>}
                </label>
              )
            })}
        </div>

        <DialogFooter className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onNewProject}
            className="justify-start"
          >
            <FolderPlus className="size-3.5" />
            New project
          </Button>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="text-xs tabular-nums text-muted-foreground">
              {selectedIDs.length} of {ACTIVE_PROJECT_LIMIT}
            </span>
            <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
