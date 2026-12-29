import { Label } from './label'
import { RadioGroup, RadioGroupItem } from './radio-group'

export default function RadioGroupDemo() {
  return (
    <RadioGroup defaultValue="relay" aria-label="Connection transport">
      <div className="flex items-center gap-2">
        <RadioGroupItem value="local" id="radio-demo-local" />
        <Label htmlFor="radio-demo-local">Local network</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem value="relay" id="radio-demo-relay" />
        <Label htmlFor="radio-demo-relay">Clara relay</Label>
      </div>
      <div className="flex items-center gap-2">
        <RadioGroupItem value="offline" id="radio-demo-offline" disabled />
        <Label htmlFor="radio-demo-offline">Offline only</Label>
      </div>
    </RadioGroup>
  )
}
