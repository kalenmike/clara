import { Badge } from '@clara/ui/components/badge'

/** Marks a row owned by a delegated child Thread so forks stay unlabelled. */
export function RunningSubagentChip() {
  return (
    <Badge variant="outline" size="micro" className="shrink-0">
      Subagent
    </Badge>
  )
}
