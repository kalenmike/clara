import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { Loader2, Plus, Settings } from 'lucide-react'
import { harnessHostSummary } from '@clara/shared-types'
import { Button } from '@clara/ui/components/button'
import { EmptySessionView } from '@/components/chat/empty-session-view'
import { InboxMonitorToggle } from '@/components/chat/inbox-monitor-toggle'
import { resolveActiveProject } from '@/features/projects/active-project'
import { projectLabel } from '@/features/projects/project-list'
import { resolveProjectWorkspaceTarget } from '@/features/projects/project-workspaces'
import { useArchivedProjects, useProjects } from '@/features/projects/use-projects'
import { useSessions } from '@/features/sessions/use-sessions'
import { useStartSession } from '@/features/sessions/use-start-session'
import { useSessionWording } from '@/features/sessions/use-wording'
import { settingsProjectPath } from '@/lib/routes'
import { readLastProject, readLastWorkspace } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

export function HomePage() {
  const { status } = useClaraConnection()
  const { projectId } = useParams<{ projectId?: string }>()
  const { lowerSingular } = useSessionWording()
  const projectsQuery = useProjects()
  const archivedProjectsQuery = useArchivedProjects()
  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data])
  const resolutionProjects = useMemo(
    () => [...projects, ...(archivedProjectsQuery.data ?? [])],
    [archivedProjectsQuery.data, projects]
  )
  const last = readLastProject()
  const project = useMemo(
    () => resolveActiveProject(resolutionProjects, projectId, last),
    [last, projectId, resolutionProjects]
  )
  const lastWorkspaceID = project ? readLastWorkspace(project.id) : null
  const workspaceTarget = useMemo(
    () => resolveProjectWorkspaceTarget(project, lastWorkspaceID),
    [lastWorkspaceID, project]
  )
  const workspace = workspaceTarget.workspace
  const sessionsQuery = useSessions(project?.id ?? null, '', Boolean(project?.workspaces.length))
  const latest = sessionsQuery.data?.data[0]
  const { startSession, pending } = useStartSession({
    projectID: project?.id,
    workspace,
    agent: latest?.agent,
  })

  if (status !== 'connected' || projectsQuery.isLoading || archivedProjectsQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Loading projects…
      </div>
    )
  }

  if (!project) {
    if (projectId) {
      return (
        <EmptySessionView
          title="Project not found"
          description="It may have been removed from the server."
        />
      )
    }
    return (
      <EmptySessionView
        title="No projects yet"
        description="Create a Clara project from the sidebar, then add a directory on a paired harness."
      />
    )
  }

  if (!workspace) {
    return (
      <EmptySessionView
        title="Add a workspace"
        description="This project does not have a workspace yet. Add a directory from Settings → Projects."
      />
    )
  }

  if (!workspaceTarget.startable) {
    return (
      <EmptySessionView
        title={`${[
          workspace.harnessLabel || 'The harness',
          harnessHostSummary(workspace.harnessHost),
        ]
          .filter(Boolean)
          .join(' · ')} is offline`}
        description={`Reconnect it, or choose another workspace from the project menu, before starting a new ${lowerSingular}.`}
        footer={<InboxMonitorToggle />}
      />
    )
  }

  return (
    <EmptySessionView
      title="What's next on the list?"
      description="Give Clara something to work on!"
      actionLabel={`New ${lowerSingular}`}
      actionIcon={<Plus className="size-4" />}
      onAction={() => startSession()}
      actionPending={pending}
      secondaryAction={
        <Button
          asChild
          variant="outline"
          size="icon"
          className="size-7 max-md:size-11"
          title={`Settings for ${projectLabel(project)}`}
        >
          <Link
            to={settingsProjectPath(project.id)}
            aria-label={`Settings for ${projectLabel(project)}`}
          >
            <Settings className="size-4 max-md:size-5" />
          </Link>
        </Button>
      }
      footer={<InboxMonitorToggle />}
    />
  )
}
