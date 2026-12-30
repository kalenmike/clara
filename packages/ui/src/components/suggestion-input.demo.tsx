import { Label } from './label'
import { SuggestionInput } from './suggestion-input'

export default function SuggestionInputDemo() {
  return (
    <div className="grid max-w-sm gap-2">
      <Label htmlFor="suggestion-input-demo">Workspace name</Label>
      <SuggestionInput
        id="suggestion-input-demo"
        placeholder="Start typing a name"
        suggestions={['Clara', 'Studio', 'Sandbox', 'Personal']}
      />
      <p className="text-caption text-muted-foreground">
        Pick a suggestion or keep typing your own value.
      </p>
    </div>
  )
}
