import { Link, useLocation } from 'react-router'
import { CaretRightIcon } from '@phosphor-icons/react'
import { List, ListItem, Text, TextLink } from '@clara/ui/components/typography'

export function CasesBreadcrumb({ caseName }: { caseName?: string }) {
  const location = useLocation()
  return (
    <nav aria-label="Breadcrumb">
      <List ordered plain className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <ListItem className="shrink-0">
          <Text as="span" variant="caption">
            <TextLink
              asChild
              variant="quiet"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring"
            >
              <Link to="/activity/cases" state={location.state}>
                Cases
              </Link>
            </TextLink>
          </Text>
        </ListItem>
        {caseName && (
          <ListItem className="flex min-w-0 items-center gap-1.5">
            <CaretRightIcon aria-hidden="true" className="size-3 shrink-0" />
            <Text
              as="span"
              variant="caption"
              aria-current="page"
              className="truncate text-foreground"
            >
              {caseName}
            </Text>
          </ListItem>
        )}
      </List>
    </nav>
  )
}
