import { Disclosure, DisclosureSummary } from './disclosure'

export default function DisclosureDemo() {
  return (
    <div className="grid max-w-md gap-3">
      <Disclosure className="rounded-control border border-border px-3 py-2">
        <DisclosureSummary className="cursor-pointer text-reading font-medium">
          What is a Space?
        </DisclosureSummary>
        <p className="pt-2 text-body text-muted-foreground">
          A Space groups Projects and their threads inside Clara.
        </p>
      </Disclosure>
      <Disclosure className="rounded-control border border-border px-3 py-2">
        <DisclosureSummary className="cursor-pointer text-reading font-medium">
          How do adapters connect?
        </DisclosureSummary>
        <p className="pt-2 text-body text-muted-foreground">
          Adapters connect out to the hub over the Clara Harness Protocol.
        </p>
      </Disclosure>
    </div>
  )
}
