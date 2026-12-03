import { createBrowserRouter, Navigate, useParams } from 'react-router'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { RouteError } from '@/components/errors/route-error'
import { AppShell } from '@/components/layout/app-shell'
import { isDesktop } from '@/lib/runtime'
import { SETTINGS_PROJECTS_PATH, settingsProjectPath } from '@/lib/routes'
import { ConnectPage } from '@/pages/connect-page'
import { HomePage } from '@/pages/home-page'

/**
 * The lab is a desktop-only surface. The route is not registered in the web
 * build, and Vite aliases its module to a stub there, so no lab code can reach
 * the deployed artifact.
 */
const labRoute = isDesktop
  ? {
      path: '/lab',
      lazy: () => import('@/pages/lab-page').then((m) => ({ Component: m.LabPage })),
      errorElement: <RouteError />,
      HydrateFallback: () => <ConnectionSplash label="Loading Clara Lab…" />,
    }
  : null

/**
 * Old project URLs stay valid as bookmarks and notification targets. Projects
 * now live under Settings, so send both the list and a project to its tab.
 */
function ProjectRedirect() {
  const { projectId } = useParams<{ projectId: string }>()
  return (
    <Navigate to={projectId ? settingsProjectPath(projectId) : SETTINGS_PROJECTS_PATH} replace />
  )
}

/**
 * Every screen except the shell, the landing view, and the pairing view loads
 * on demand. They are separate chunks so a cold start does not pay for the chat
 * transcript renderer, the settings cards, or the activity timeline before the
 * user opens them, and so a deploy only re-downloads the screens that changed.
 *
 * The shell and `/connect` stay eager: the shell is the frame for every route,
 * and pairing is the first thing an unpaired install shows.
 */
export const router = createBrowserRouter([
  ...(labRoute ? [labRoute] : []),
  { path: '/connect', element: <ConnectPage />, errorElement: <RouteError /> },
  {
    // The hub panel is a full-window surface, so it stays outside the app shell
    // and owns its own connection gate.
    path: '/hub',
    lazy: () => import('@/pages/hub-panel-page').then((m) => ({ Component: m.HubPanelPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading the hub panel…" />,
  },
  {
    // Activity and Settings are full-window surfaces too: they keep the header
    // and its section tabs but drop the project sidebar and its banners.
    path: '/activity',
    lazy: () => import('@/pages/activity-page').then((m) => ({ Component: m.ActivityPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading activity…" />,
  },
  {
    // A splat keeps `/settings`, `/settings/projects`, and a project detail on
    // one route, so switching tabs or opening a project does not remount the
    // screen and the local tab state survives browser Back.
    path: '/settings/*',
    lazy: () => import('@/pages/settings-page').then((m) => ({ Component: m.SettingsPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading settings…" />,
  },
  { path: '/projects', element: <Navigate to={SETTINGS_PROJECTS_PATH} replace /> },
  { path: '/p/:projectId', element: <ProjectRedirect /> },
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    // A deep link matches a lazy screen, so the first paint waits for that chunk.
    // The splash keeps the wait from looking like an empty window.
    HydrateFallback: () => <ConnectionSplash label="Loading Clara…" />,
    children: [
      { index: true, element: <HomePage /> },
      {
        path: 'p/:projectId/s/:sessionId',
        lazy: () => import('@/pages/chat-page').then((m) => ({ Component: m.ChatPage })),
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
