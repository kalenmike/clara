import * as React from 'react'
import { Checkbox } from './checkbox'
import { Label } from './label'

export default function CheckboxDemo() {
  const [checked, setChecked] = React.useState(true)

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <Checkbox
          id="checkbox-demo-controlled"
          checked={checked}
          onCheckedChange={(value) => setChecked(value === true)}
        />
        <Label htmlFor="checkbox-demo-controlled">Notify me about new threads</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="checkbox-demo-uncontrolled" defaultChecked />
        <Label htmlFor="checkbox-demo-uncontrolled">Include archived projects</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="checkbox-demo-disabled" disabled />
        <Label htmlFor="checkbox-demo-disabled">Sync over metered network</Label>
      </div>
    </div>
  )
}
