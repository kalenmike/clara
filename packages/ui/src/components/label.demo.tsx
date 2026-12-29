import { Checkbox } from './checkbox'
import { Input } from './input'
import { Label } from './label'

export default function LabelDemo() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="label-demo-title">Thread title</Label>
        <Input id="label-demo-title" placeholder="Release checklist" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="label-demo-branch" variant="caption">
          Branch name
        </Label>
        <Input id="label-demo-branch" placeholder="feature/release" />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="label-demo-pinned" defaultChecked />
        <Label htmlFor="label-demo-pinned">Pin to Space</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="label-demo-disabled" disabled />
        <Label htmlFor="label-demo-disabled">Sync automatically</Label>
      </div>
    </div>
  )
}
