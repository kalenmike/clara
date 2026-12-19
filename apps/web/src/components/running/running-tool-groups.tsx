import type { ClaraRunningHarness, ClaraSpace } from '@clara/api-contract'
import { RunningToolRow } from '@/components/running/running-tool-row'
import { Card } from '@clara/ui/components/card'
import type { RunningSpaceGroup } from '@/features/running/running-tools'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'

export function RunningToolGroups({
  groups,
  spacesByID,
  harnesses,
  now,
}: {
  groups: readonly RunningSpaceGroup[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  harnesses: readonly ClaraRunningHarness[]
  now: number
}) {
  return (
    <div className="space-y-7">
      {groups.map((spaceGroup) => {
        const space = spacesByID.get(spaceGroup.spaceID)
        const projects = space
          ? new Map(space.projects.map((project) => [project.id, project] as const))
          : undefined
        return (
          <section key={spaceGroup.spaceID} aria-label={space ? spaceLabel(space) : 'Other Spaces'}>
            <h2 className="mb-3 text-sm font-semibold tracking-tight">
              {space ? spaceLabel(space) : 'Other Spaces'}
            </h2>
            <div className="space-y-4">
              {spaceGroup.projects.map((projectGroup) => {
                const project = projects?.get(projectGroup.projectID)
                return (
                  <div key={projectGroup.projectID}>
                    <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
                      {project ? projectLabel(project) : 'Other Projects'}
                    </h3>
                    <Card className="gap-0 overflow-hidden py-0">
                      <ul className="divide-y">
                        {projectGroup.items.map((tool) => (
                          <RunningToolRow
                            key={`${tool.thread.id}:${tool.id}`}
                            tool={tool}
                            harnesses={harnesses}
                            now={now}
                          />
                        ))}
                      </ul>
                    </Card>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
