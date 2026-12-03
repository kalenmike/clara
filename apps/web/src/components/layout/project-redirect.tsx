import { Navigate, useParams } from 'react-router'
import { SETTINGS_PROJECTS_PATH, settingsProjectPath } from '@/lib/routes'

/** Keeps old project bookmarks and notification links working. */
export function ProjectRedirect() {
  const { projectId } = useParams<{ projectId: string }>()
  return (
    <Navigate to={projectId ? settingsProjectPath(projectId) : SETTINGS_PROJECTS_PATH} replace />
  )
}
