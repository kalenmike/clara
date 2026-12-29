import { Input } from './input'
import { Label } from './label'

export default function InputDemo() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="input-demo-basic">Display name</Label>
        <Input id="input-demo-basic" placeholder="Ada Lovelace" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="input-demo-disabled">Device alias</Label>
        <Input id="input-demo-disabled" defaultValue="Studio Mac mini" disabled />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="input-demo-invalid">Hub URL</Label>
        <Input id="input-demo-invalid" defaultValue="not-a-url" aria-invalid="true" />
        <p className="text-caption text-destructive">
          Enter a valid URL including http:// or https://.
        </p>
      </div>
    </div>
  )
}
