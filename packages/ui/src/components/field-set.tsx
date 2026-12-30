import type { ComponentProps } from 'react'

function FieldSet(props: ComponentProps<'fieldset'>) {
  return <fieldset data-slot="field-set" {...props} />
}

function FieldLegend(props: ComponentProps<'legend'>) {
  return <legend data-slot="field-legend" {...props} />
}

export { FieldSet, FieldLegend }
