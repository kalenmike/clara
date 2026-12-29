import { type ReactNode } from 'react'
import { Button } from '@clara/ui/components/button'
import {
  ArrowsLeftRightIcon,
  PlugsConnectedIcon,
  CloudIcon,
  ArrowSquareOutIcon,
  LaptopIcon,
  HardDrivesIcon,
} from '@phosphor-icons/react'
import type { PanelSnapshot } from '@clara/shared-types'
import type { SetupState } from '../../lib/onboarding.ts'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Heading,
  Text,
  TextLink,
} from '@clara/ui/components/typography'

const TAB_GUIDE = [
  ['Home', 'Hub health, transport status, and recent activity.'],
  ['Harness', 'Pair adapters, test a harness, and choose the active backend.'],
  ['Network', 'Local, relay, and push transports.'],
  ['Clients', 'Live browser sessions and paired devices.'],
  ['Traffic', 'Bytes, requests, and errors through the hub.'],
  ['Activity', 'In-memory events and storage health.'],
  ['Settings', 'Web URL, appearance, client sync, and reconfigure setup.'],
] as const

export function GuideStep({ snapshot, setup }: { snapshot: PanelSnapshot; setup: SetupState }) {
  const webUrl = snapshot.config.pairingBaseUrl.value.replace(/\/+$/, '')
  const pairedHarnesses = snapshot.harnesses.filter((harness) => !harness.forgottenAt).length
  const pathLabel =
    setup.path === 'relay'
      ? 'Remote via relay'
      : setup.path === 'local'
        ? 'Local only'
        : 'Not chosen'

  return (
    <div className="space-y-4">
      <div className="rounded-popover border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
        <div className="flex flex-wrap items-center gap-2">
          <Heading level={3} variant="body" className="leading-normal">
            Setup complete
          </Heading>
          <StatusBadge tone="success">Ready</StatusBadge>
        </div>
        <DescriptionList
          variant="caption"
          className="mt-2 grid gap-x-4 gap-y-1 leading-4 sm:grid-cols-3"
        >
          <div>
            <DescriptionTerm className="text-muted-foreground">Connection path</DescriptionTerm>
            <DescriptionDetails className="font-medium">{pathLabel}</DescriptionDetails>
          </div>
          <div>
            <DescriptionTerm className="text-muted-foreground">Harness</DescriptionTerm>
            <DescriptionDetails className="font-medium">
              {pairedHarnesses > 0 ? `${pairedHarnesses} paired` : 'Not paired'}
            </DescriptionDetails>
          </div>
          <div>
            <DescriptionTerm className="text-muted-foreground">Clients</DescriptionTerm>
            <DescriptionDetails className="font-medium">
              {snapshot.devices.filter((device) => device.revokedAt === undefined).length} paired
            </DescriptionDetails>
          </div>
        </DescriptionList>
        <Button asChild variant="outline" className="mt-2">
          <TextLink
            href={webUrl}
            target="_blank"
            rel="noreferrer"
            variant="quiet"
            className="hover:no-underline"
          >
            <ArrowSquareOutIcon className="size-3.5" aria-hidden="true" />
            Open Clara
          </TextLink>
        </Button>
      </div>

      <div>
        <Heading level={3} variant="body" className="leading-normal">
          How Clara works
        </Heading>
        <Text variant="caption" tone="muted" className="mt-1">
          Clara has a hub on your machine, an adapter next to each harness, and paired clients that
          connect out to the hub.
        </Text>
      </div>

      <div className="rounded-popover border border-border bg-muted p-3">
        <Text
          as="div"
          variant="caption"
          weight="medium"
          className="flex flex-wrap items-center justify-center gap-2"
        >
          <DiagramNode icon={<LaptopIcon className="size-3.5" />} label="Clients" />
          <ArrowsLeftRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <DiagramNode icon={<HardDrivesIcon className="size-3.5" />} label="Hub" />
          <ArrowsLeftRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <DiagramNode icon={<PlugsConnectedIcon className="size-3.5" />} label="Adapter" />
          <ArrowsLeftRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <DiagramNode icon={<PlugsConnectedIcon className="size-3.5" />} label="Harness" />
        </Text>
        <Text
          as="div"
          variant="micro"
          tone="muted"
          className="mt-2 flex items-center justify-center gap-2"
        >
          <CloudIcon className="size-3.5" aria-hidden="true" />
          Optional relay for clients and adapters on another network. It sees encrypted frames only.
        </Text>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <Concept
          title="Hub"
          body="The service on this machine. It authenticates clients, stores pairings, and routes requests to adapters."
        />
        <Concept
          title="Harness"
          body="The agent server that runs threads, such as OpenCode or Claude Code."
        />
        <Concept
          title="Adapter"
          body="The bridge on the harness machine. It connects out to the hub and holds the harness credentials."
        />
        <Concept
          title="Clients"
          body="Browsers and phones paired to the hub. Each device has its own key and can be revoked."
        />
      </div>

      <div>
        <Heading level={3} variant="caption" className="leading-normal">
          What each view is for
        </Heading>
        <DescriptionList
          variant="caption"
          className="mt-1.5 divide-y divide-border rounded-popover border border-border leading-4"
        >
          {TAB_GUIDE.map(([label, body]) => (
            <div key={label} className="flex gap-3 px-3 py-1.5">
              <DescriptionTerm className="w-20 shrink-0 font-medium">{label}</DescriptionTerm>
              <DescriptionDetails className="text-muted-foreground">{body}</DescriptionDetails>
            </div>
          ))}
        </DescriptionList>
      </div>

      <Text variant="micro" tone="muted">
        Keep the panel on loopback or behind an SSH tunnel. Pair devices from Clients; use the relay
        for remote access. Reconfigure this flow from Settings → Setup.
      </Text>
    </div>
  )
}

function DiagramNode({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-trace border border-border bg-card px-2 py-1 ">
      <span className="text-muted-foreground">{icon}</span>
      {label}
    </span>
  )
}

function Concept({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-popover border border-border p-2.5">
      <Text variant="caption" weight="semibold">
        {title}
      </Text>
      <Text variant="caption" tone="muted" className="mt-0.5">
        {body}
      </Text>
    </div>
  )
}
