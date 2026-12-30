import * as React from 'react'
import { Input } from './input'

function SuggestionInput({
  suggestions,
  id,
  list,
  ...props
}: React.ComponentProps<typeof Input> & { suggestions: readonly string[] }) {
  const generatedId = React.useId()
  const datalistId = list ?? `${generatedId}-suggestions`

  return (
    <>
      <Input id={id} list={datalistId} {...props} />
      <datalist id={datalistId}>
        {suggestions.map((suggestion) => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
    </>
  )
}

export { SuggestionInput }
