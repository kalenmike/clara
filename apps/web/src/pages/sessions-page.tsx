import { useMemo } from 'react'
import { Link } from 'react-router'
import { Loader2 } from 'lucide-react'
import { ProjectMetaCard } from '@/components/projects/project-meta-card'
import { ProjectOverviewCard } from '@/components/projects/project-overview-card'
import { Button } from '@clara/ui/components/button'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { resolveProjectWorkspaceTarget } from '@/features/projects/project-workspaces'
import { useProject } from '@/features/projects/use-projects'
import { useProjectStats } from '@/features/projects/use-project-stats'
import { SETTINGS_PROJECTS_PATH } from '@/lib/routes'
import { readLastWorkspace } from '@/lib/storage'

/**
 * One project's details and settings. It is mounted inside the Settings
 * Projects tab, so the Settings page supplies the frame and scrolling surface.
 * Sessions stay out of this page because the sidebar already lists them.
 */
export function ProjectView({ projectID }: { projectID: string }) {
  const projectQuery = useProject(projectID)
  const project = projectQuery.project
  const statsQuery = useProjectStats(project?.id ?? null)
  const lastWorkspaceID = project ? readLastWorkspace(project.id) : null
  const workspace = useMemo(
    () => resolveProjectWorkspaceTarget(project, lastWorkspaceID).workspace,
    [lastWorkspaceID, project]
  )

  if (projectQuery.isLoading) {
    return (
      <Centered>
        <Loader2 className="size-4 animate-spin" /> Loading project…
      </Centered>
    )
  }

  if (!project) {
    return (
      <Centered>
        <div className="text-center">
          <p className="text-sm font-medium">Project not found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            It may have been removed from the server.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-4">
            <Link to={SETTINGS_PROJECTS_PATH}>Back to projects</Link>
          </Button>
        </div>
      </Centered>
    )
  }

  return (
    <HarnessScopeProvider harnessID={workspace?.harnessID}>
      <div className="space-y-4">
        <ProjectOverviewCard
          project={project}
          stats={statsQuery.data}
          statsPending={statsQuery.isPending}
          statsFailed={statsQuery.isError}
        />
        <ProjectMetaCard
          project={project}
          stats={statsQuery.data}
          statsPending={statsQuery.isPending}
        />
      </div>
    </HarnessScopeProvider>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
      {children}
    </div>
  )
}
