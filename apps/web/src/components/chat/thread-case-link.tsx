import { Link } from 'react-router'
import { BriefcaseIcon } from '@phosphor-icons/react'
import { caseDetailPath } from '@/features/cases/case-presentation'

/** A compact link from a thread title to its linked Case. */
export function ThreadCaseLink({ caseID }: { caseID: string }) {
  return (
    <Link
      to={caseDetailPath(caseID)}
      aria-label="Open case"
      title="Open case"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <BriefcaseIcon className="size-3.5" />
    </Link>
  )
}
