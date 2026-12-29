import { ArrowUpRightIcon } from '@phosphor-icons/react'
import { Button } from './button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from './card'

export default function CardDemo() {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle>Deploy preview</CardTitle>
        <CardDescription>
          Review the latest build before promoting it to production.
        </CardDescription>
        <CardAction>
          <Button variant="ghost" size="icon-sm" aria-label="Open preview">
            <ArrowUpRightIcon />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="text-body text-muted-foreground">
        12 files changed with 3 new screens. The preview stays available for seven days.
      </CardContent>
      <CardFooter className="gap-2">
        <Button size="sm">Promote</Button>
        <Button size="sm" variant="outline">
          Review changes
        </Button>
      </CardFooter>
    </Card>
  )
}
