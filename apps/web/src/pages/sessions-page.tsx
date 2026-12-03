import { useMemo } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, FolderGit2, Loader2 } from 'lucide-react'
import { ProjectInfoCard } from '@/components/projects/project-info-card'
import { ProjectSettingsCard } from '@/components/projects/project-settings-card'
import { Button } from '@clara/ui/components/button'
import { HarnessScopeProvider } from '@/features/harness/harness-scope'
import { projectLabel } from '@/features/projects/project-list'
import { resolveProjectWorkspaceTarget } from '@/features/projects/project-workspaces'
import { useProject } from '@/features/projects/use-projects'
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
        <div className="flex min-w-0 items-start gap-2">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="-ml-2 size-8 shrink-0"
            aria-label="Back to projects"
            title="Back to projects"
          >
            <Link to={SETTINGS_PROJECTS_PATH}>
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <FolderGit2 className="size-3.5" />
              <span>Project</span>
            </div>
            <h2 className="mt-1 truncate text-lg font-semibold tracking-tight">
              {projectLabel(project)}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">Project details and settings.</p>
          </div>
        </div>

        <ProjectInfoCard project={project} />
        <ProjectSettingsCard project={project} />
      </div>
    </HarnessScopeProvider>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed p-8 text-sm text-muted-foreground">
      {children}
    </div>
  )
}
