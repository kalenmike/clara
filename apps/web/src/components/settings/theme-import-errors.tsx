import { FileJsIcon } from '@phosphor-icons/react'
import type { ThemeParseError } from '@clara/theme'
import { List, ListItem, Text } from '@clara/ui/components/typography'

export function ThemeImportErrors({ errors }: { errors: ThemeParseError[] }) {
  return (
    <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
      <Text
        as="div"
        size="xs"
        weight="medium"
        tone="destructive"
        className="flex items-center gap-1.5"
      >
        <FileJsIcon className="size-3.5" />
        This theme cannot be imported
      </Text>
      <List plain className="mt-2 space-y-1">
        {errors.slice(0, 8).map((error) => (
          <ListItem key={`${error.path}:${error.message}`}>
            <Text as="span" size="inherit" font="mono" className="text-foreground">
              {error.path}
            </Text>
            <Text as="span" size="inherit" tone="muted">
              {' '}
              {error.message}
            </Text>
          </ListItem>
        ))}
        {errors.length > 8 && (
          <ListItem>
            <Text size="inherit" tone="muted">
              {errors.length - 8} more problems
            </Text>
          </ListItem>
        )}
      </List>
    </div>
  )
}
