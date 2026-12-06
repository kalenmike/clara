export type ActivityTab = 'cases' | 'threads'

export const ACTIVITY_TABS: readonly { value: ActivityTab; label: string; to: string }[] = [
  { value: 'cases', label: 'Cases', to: '/activity/cases' },
  { value: 'threads', label: 'Threads', to: '/activity' },
]

/** The tab a route belongs to. Bare `/activity` remains the raw Threads view. */
export function activityTabForPath(pathname: string): ActivityTab {
  return pathname === '/activity' || pathname === '/activity/' ? 'threads' : 'cases'
}
