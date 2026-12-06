import { WifiSlashIcon } from '@phosphor-icons/react'
import type { ClaraActivityHarness, ClaraActivityThread, ClaraProject } from '@clara/api-contract'
import { ActivityCard } from '@/components/activity/activity-card'
import { Badge } from '@clara/ui/components/badge'
import { activityThreadPath } from '@/features/activity/activity-threads'
import { projectLabel } from '@/features/projects/project-locations'

export function ActivityHarnessSection({
  harness,
  threads,
  projectByID,
}: {
  harness: ClaraActivityHarness
  threads: ClaraActivityThread[]
  projectByID: ReadonlyMap<string, ClaraProject>
}) {
  return (
    <section className="space-y-3" aria-label={harness.label}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight">{harness.label}</h2>
        {!harness.online ? (
          <Badge variant="outline" className="gap-1 text-[10px]">
            <WifiSlashIcon className="size-3" /> Offline
          </Badge>
        ) : harness.ok ? (
          <Badge variant="secondary" className="text-[10px]">
            {threads.length} active
          </Badge>
        ) : (
          <Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400">
            Partial
          </Badge>
        )}
      </div>

      {harness.message && (
        <p className="break-words text-[11px] text-muted-foreground">{harness.message}</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {threads.map((item) => {
          const project = item.thread.projectID ? projectByID.get(item.thread.projectID) : undefined
          return (
            <ActivityCard
              key={`${item.harnessID}:${item.thread.id}`}
              item={item}
              harness={harness}
              projectName={project ? projectLabel(project) : (item.thread.projectID ?? 'Project')}
              href={activityThreadPath(item, harness)}
            />
          )
        })}
      </div>
    </section>
  )
}
