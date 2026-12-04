import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FolderGit2, FolderPlus, Loader2 } from 'lucide-react'
import { AddProjectDialog } from '@/components/projects/add-project-dialog'
import { ProjectCard } from '@/components/projects/project-card'
import { ProjectFilter } from '@/components/projects/project-filter'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { filterVisibleProjects, sortProjectsByRecency } from '@/features/projects/project-list'
import { useProjectSessionPresence } from '@/features/projects/use-project-presence'
import { useShowArchivedProjects } from '@/features/projects/use-show-archived-projects'
import { useShowEmptyProjects } from '@/features/projects/use-show-empty-projects'
import { useArchivedProjects, useProjects } from '@/features/projects/use-projects'
import { formatCount } from '@/lib/format'

/**
 * The project browser. It is mounted inside the Settings Projects tab, so it
 * owns its content only: the Settings page provides the frame, heading, and
 * scrolling surface.
 */
export function ProjectsView() {
  const queryClient = useQueryClient()
  const projectsQuery = useProjects()
  const archivedQuery = useArchivedProjects()
  const { showEmpty, setShowEmpty } = useShowEmptyProjects()
  const { showArchived } = useShowArchivedProjects()
  const [addOpen, setAddOpen] = useState(false)
  const active = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const archived = useMemo(() => archivedQuery.data ?? [], [archivedQuery.data])
  const projects = useMemo(
    () => sortProjectsByRecency(showArchived ? [...active, ...archived] : active),
    [active, archived, showArchived]
  )
  const projectIDs = useMemo(
    () => projects.filter((project) => project.workspaces.length > 0).map((project) => project.id),
    [projects]
  )
  const {
    hasSessions,
    incomplete: presenceIncomplete,
    pending: presencePending,
    failed: presenceFailed,
  } = useProjectSessionPresence(projectIDs, !showEmpty)
  const visibleProjects = useMemo(
    () => filterVisibleProjects(projects, hasSessions, showEmpty, presenceIncomplete),
    [hasSessions, presenceIncomplete, projects, showEmpty]
  )

  const loading =
    projectsQuery.isLoading ||
    (showArchived && archivedQuery.isLoading) ||
    (!showEmpty && presencePending)
  const hiddenCount = projects.length - visibleProjects.length
  const description = loading
    ? 'Loading projects…'
    : hiddenCount > 0
      ? `${formatCount(visibleProjects.length)} of ${formatCount(projects.length)} projects`
      : `${formatCount(visibleProjects.length)} ${visibleProjects.length === 1 ? 'project' : 'projects'}`

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <FolderGit2 className="size-4" /> Projects
            {!loading && (
              <Badge variant="secondary" className="text-[10px]">
                {formatCount(visibleProjects.length)}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
          <CardAction className="flex flex-wrap items-center justify-end gap-1">
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <FolderPlus className="size-4" /> New project
            </Button>
            <ProjectFilter />
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {loading ? (
            <Centered>
              <Loader2 className="size-4 animate-spin" /> Loading projects…
            </Centered>
          ) : projectsQuery.isError ? (
            <Centered>
              <div className="text-center">
                <p className="text-sm font-medium">Could not load projects</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  The hub did not answer. Try again.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => void projectsQuery.refetch()}
                >
                  Retry
                </Button>
              </div>
            </Centered>
          ) : (
            <>
              {presenceFailed && visibleProjects.length > 0 && (
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
                  Some projects could not be checked for sessions.{' '}
                  <button
                    className="underline"
                    onClick={() =>
                      void queryClient.invalidateQueries({ queryKey: ['project-presence'] })
                    }
                  >
                    Retry
                  </button>
                </div>
              )}

              {presenceIncomplete.size > 0 && (
                <div className="rounded-lg bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
                  Some projects span a harness that is offline or failed to answer. Their counts may
                  be incomplete.
                </div>
              )}

              {visibleProjects.length === 0 ? (
                presenceFailed ? (
                  <EmptyState
                    title="Could not check for sessions"
                    description="The hub could not load sessions for these projects. Try again or show every project."
                  >
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void queryClient.invalidateQueries({ queryKey: ['project-presence'] })
                      }
                    >
                      Retry
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setShowEmpty(true)}>
                      Show empty projects
                    </Button>
                  </EmptyState>
                ) : projects.length === 0 ? (
                  <EmptyState
                    title="No projects yet"
                    description="Create a Clara project, then add a directory on one or more paired harnesses."
                  >
                    <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                      <FolderPlus className="size-4" /> New project
                    </Button>
                  </EmptyState>
                ) : (
                  <EmptyState
                    title="No projects with sessions"
                    description={`Every visible project is empty${showArchived ? '' : ' or archived'}.`}
                  >
                    <Button variant="outline" size="sm" onClick={() => setShowEmpty(true)}>
                      Show empty projects
                    </Button>
                  </EmptyState>
                )
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {visibleProjects.map((project) => (
                    <ProjectCard key={project.id} project={project} />
                  ))}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <AddProjectDialog open={addOpen} onOpenChange={setAddOpen} />
    </>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      {children}
    </div>
  )
}

function EmptyState({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <div className="p-6 text-center">
      <FolderGit2 className="mx-auto size-8 text-muted-foreground" />
      <p className="mt-3 text-sm font-medium">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
    </div>
  )
}
