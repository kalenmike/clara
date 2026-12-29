import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { useCostDisplay } from '@/features/cost/use-cost-display'
import { CoinsIcon } from '@phosphor-icons/react'

export function CostCard() {
  const { estimateMissing, setEstimateMissing } = useCostDisplay()

  return (
    <Card id="setting-cost-display">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <CoinsIcon className="size-4" /> Cost display
        </CardTitle>
        <CardDescription>
          Clara always shows a reported cost above zero. When the reported cost is zero, it can
          estimate the cost from model prices instead.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div id="setting-cost-estimate" className="flex items-center justify-between gap-4">
          <div>
            <Text>Estimate missing costs</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Use a harness estimate or the model catalog when the reported cost is zero.
            </Text>
          </div>
          <Switch
            checked={estimateMissing}
            onCheckedChange={setEstimateMissing}
            aria-label="Estimate missing costs"
          />
        </div>

        <Text variant="caption" tone="muted">
          Estimates are marked with{' '}
          <Text as="span" variant="inherit" font="mono">
            ~
          </Text>
          . They use the model catalog on this server and are not your remaining Go allowance. A
          thread that switched models is estimated with its current model. If Clara cannot estimate
          a cost, Thread info shows Unavailable.
        </Text>
      </CardContent>
    </Card>
  )
}
