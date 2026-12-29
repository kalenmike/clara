import { Link } from 'react-router'
import { CaretRightIcon } from '@phosphor-icons/react'
import { List, ListItem, TextLink } from '@clara/ui/components/typography'

export function CasesBreadcrumb({ caseName }: { caseName?: string }) {
  return (
    <nav aria-label="Breadcrumb">
      <List
        ordered
        plain
        className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
      >
        <ListItem className="shrink-0">
          <TextLink
            asChild
            variant="quiet"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring"
          >
            <Link to="/activity/cases">Cases</Link>
          </TextLink>
        </ListItem>
        {caseName && (
          <ListItem className="flex min-w-0 items-center gap-1.5">
            <CaretRightIcon aria-hidden="true" className="size-3 shrink-0" />
            <span aria-current="page" className="truncate text-foreground">
              {caseName}
            </span>
          </ListItem>
        )}
      </List>
    </nav>
  )
}
