export type ActivityTab = 'cases' | 'threads'

export const ACTIVITY_TABS: readonly { value: ActivityTab; label: string; to: string }[] = [
  { value: 'cases', label: 'Cases', to: '/activity/cases' },
  { value: 'threads', label: 'Threads', to: '/activity/threads' },
]

/** The tab a route belongs to. `/activity` itself redirects to Cases. */
export function activityTabForPath(pathname: string): ActivityTab {
  return pathname === '/activity/threads' || pathname.startsWith('/activity/threads/')
    ? 'threads'
    : 'cases'
}
