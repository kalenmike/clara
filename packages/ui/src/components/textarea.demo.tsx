import { Label } from './label'
import { Textarea } from './textarea'

export default function TextareaDemo() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="textarea-demo-basic">Prompt</Label>
        <Textarea id="textarea-demo-basic" placeholder="Describe the task..." />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="textarea-demo-disabled">System note</Label>
        <Textarea id="textarea-demo-disabled" defaultValue="Read-only context." disabled />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="textarea-demo-invalid">Commit message</Label>
        <Textarea id="textarea-demo-invalid" defaultValue="fix" aria-invalid="true" />
        <p className="text-caption text-destructive">Use at least 12 characters.</p>
      </div>
    </div>
  )
}
