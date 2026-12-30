import { FieldLegend, FieldSet } from './field-set'
import { Input } from './input'
import { Label } from './label'

export default function FieldSetDemo() {
  return (
    <FieldSet className="grid max-w-sm gap-3">
      <FieldLegend className="text-reading font-medium">Notifications</FieldLegend>
      <div className="grid gap-2">
        <Label htmlFor="field-set-demo-email">Email</Label>
        <Input id="field-set-demo-email" type="email" placeholder="you@example.com" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="field-set-demo-webhook">Webhook URL</Label>
        <Input id="field-set-demo-webhook" type="url" placeholder="https://example.com/hook" />
      </div>
    </FieldSet>
  )
}
