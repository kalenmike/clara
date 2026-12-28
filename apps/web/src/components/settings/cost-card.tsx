import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Switch } from '@clara/ui/components/switch'
import { useCostDisplay } from '@/features/cost/use-cost-display'
import { CoinsIcon } from '@phosphor-icons/react'

export function CostCard() {
  const { estimateMissing, setEstimateMissing } = useCostDisplay()

  return (
    <Card id="setting-cost-display">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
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
            <div className="text-sm">Estimate missing costs</div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Use a harness estimate or the model catalog when the reported cost is zero.
            </p>
          </div>
          <Switch
            checked={estimateMissing}
            onCheckedChange={setEstimateMissing}
            aria-label="Estimate missing costs"
          />
        </div>

        <p className="text-[11px] text-muted-foreground">
          Estimates are marked with <span className="font-mono">~</span>. They use the model catalog
          on this server and are not your remaining Go allowance. A thread that switched models is
          estimated with its current model. If Clara cannot estimate a cost, Thread info shows
          Unavailable.
        </p>
      </CardContent>
    </Card>
  )
}
