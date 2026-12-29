import { Link } from 'react-router'
import { CaretRightIcon } from '@phosphor-icons/react'

export function CasesBreadcrumb({ caseName }: { caseName?: string }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <li className="shrink-0">
          <Link
            to="/activity/cases"
            className="rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Cases
          </Link>
        </li>
        {caseName && (
          <li className="flex min-w-0 items-center gap-1.5">
            <CaretRightIcon aria-hidden="true" className="size-3 shrink-0" />
            <span aria-current="page" className="truncate text-foreground">
              {caseName}
            </span>
          </li>
        )}
      </ol>
    </nav>
  )
}
