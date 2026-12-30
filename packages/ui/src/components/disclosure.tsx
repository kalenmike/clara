import type { ComponentProps } from 'react'

function Disclosure(props: ComponentProps<'details'>) {
  return <details data-slot="disclosure" {...props} />
}

function DisclosureSummary(props: ComponentProps<'summary'>) {
  return <summary data-slot="disclosure-summary" {...props} />
}

export { Disclosure, DisclosureSummary }
