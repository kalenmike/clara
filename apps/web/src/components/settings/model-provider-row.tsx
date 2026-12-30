import { useState } from 'react'

import type { ClaraModel } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { ModelDetails } from '@/components/settings/model-details'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon, CpuIcon } from '@phosphor-icons/react'

export function ModelProviderRow({
  providerID,
  providerName,
  models,
  providerHidden,
  isModelHidden,
  onProviderHiddenChange,
  onModelHiddenChange,
}: {
  providerID: string
  providerName: string
  models: ClaraModel[]
  providerHidden: boolean
  isModelHidden: (providerID: string, modelID: string) => boolean
  onProviderHiddenChange: (providerID: string, hidden: boolean) => void
  onModelHiddenChange: (providerID: string, modelID: string, hidden: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const hiddenCount = models.filter((model) => isModelHidden(providerID, model.modelID)).length

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-2 px-2 py-1.5">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="flex h-auto min-w-0 flex-1 items-center justify-start gap-2 rounded-control px-1 py-1 text-left font-normal hover:state-hover aria-expanded:bg-none!"
            aria-label={`${open ? 'Collapse' : 'Expand'} ${providerName}`}
          >
            <CaretRightIcon
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform',
                open && 'rotate-90'
              )}
            />
            <Text as="span" variant="caption" weight="medium" className="truncate">
              {providerName}
            </Text>
            <Text as="span" variant="micro" tone="muted" className="shrink-0">
              {models.length} {models.length === 1 ? 'model' : 'models'}
            </Text>
            {providerHidden ? (
              <Text as="span" variant="micro" tone="muted" className="shrink-0">
                · hidden
              </Text>
            ) : hiddenCount > 0 ? (
              <Text as="span" variant="micro" tone="muted" className="shrink-0">
                · {hiddenCount} hidden
              </Text>
            ) : null}
          </Button>
        </CollapsibleTrigger>
        <Switch
          checked={!providerHidden}
          onCheckedChange={(checked) => onProviderHiddenChange(providerID, !checked)}
          aria-label={`Show ${providerName} models`}
        />
      </div>

      <CollapsibleContent>
        <div className="border-t">
          {models.map((model) => {
            const hidden = isModelHidden(providerID, model.modelID)
            return (
              <div
                key={model.modelID}
                className={cn(
                  'space-y-1.5 border-b px-2 py-2.5 last:border-b-0',
                  hidden && 'opacity-60'
                )}
              >
                <div className="flex items-start gap-2">
                  <CpuIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Text as="span" variant="caption" weight="medium" className="truncate">
                        {model.name}
                      </Text>
                      {model.status !== 'active' && (
                        <Badge variant="outline" className="shrink-0">
                          {model.status}
                        </Badge>
                      )}
                    </div>
                    <Text as="div" variant="micro" font="mono" tone="muted" className="truncate">
                      {model.providerID}/{model.modelID}
                    </Text>
                  </div>
                  <Switch
                    checked={!hidden}
                    disabled={providerHidden}
                    onCheckedChange={(checked) =>
                      onModelHiddenChange(providerID, model.modelID, !checked)
                    }
                    aria-label={`Show ${model.name}`}
                  />
                </div>
                <ModelDetails model={model} />
              </div>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
