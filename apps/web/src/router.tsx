import { createBrowserRouter, Navigate } from 'react-router'
import { ConnectionSplash } from '@/components/connect/connection-splash'
import { RouteError } from '@/components/errors/route-error'
import { AppShell } from '@/components/layout/app-shell'
import { isDesktop } from '@/lib/runtime'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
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
    // Cases are the only Activity surface now. Old /activity bookmarks and the
    // retired raw Inbox/Outbox route land on Cases.
    path: '/activity',
    element: <Navigate to="/activity/cases" replace />,
  },
  {
    path: '/activity/threads',
    element: <Navigate to="/activity/cases" replace />,
  },
  {
    // Cases and Settings are full-window surfaces too: they keep the header
    // but drop the project sidebar and its banners.
    path: '/activity/cases',
    lazy: () => import('@/pages/cases-page').then((m) => ({ Component: m.CasesPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading cases…" />,
  },
  {
    path: '/activity/cases/:caseID',
    lazy: () => import('@/pages/case-detail-page').then((m) => ({ Component: m.CaseDetailPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading case…" />,
  },
  {
    path: '/running',
    lazy: () => import('@/pages/running-page').then((m) => ({ Component: m.RunningPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading running activity…" />,
  },
  {
    // Older History bookmarks return to the normal workspace; saved threads
    // already live in the normal thread list and open on the chat route.
    path: '/history',
    element: <Navigate to="/" replace />,
  },
  {
    // A splat keeps `/settings`, `/settings/spaces`, and a space detail on
    // one route, so switching tabs or opening a space does not remount the
    // screen and the local tab state survives browser Back.
    path: '/settings/*',
    lazy: () => import('@/pages/settings-page').then((m) => ({ Component: m.SettingsPage })),
    errorElement: <RouteError />,
    HydrateFallback: () => <ConnectionSplash label="Loading settings…" />,
  },
  { path: '/spaces', element: <Navigate to={SETTINGS_SPACES_PATH} replace /> },
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    // A deep link matches a lazy screen, so the first paint waits for that chunk.
    // The splash keeps the wait from looking like an empty window.
    HydrateFallback: () => <ConnectionSplash label="Loading Clara…" />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 's/:spaceId', element: <HomePage /> },
      {
        path: 's/:spaceId/t/:threadId',
        lazy: () => import('@/pages/thread-page').then((m) => ({ Component: m.ThreadPage })),
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
