import { connectClara, type ClaraEvent } from '@clara/sdk'
import { createBrowserDeviceStore } from '@clara/sdk/browser'

const status = document.getElementById('status')!
const log = document.getElementById('log')!
const input = document.getElementById('pairing') as HTMLInputElement
const form = document.getElementById('pair-form')!

function append(line: string): void {
  log.textContent += `${line}\n`
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  const pairing = input.value.trim()
  if (!pairing) return
  void run(pairing).catch((cause: unknown) => {
    status.textContent = cause instanceof Error ? cause.message : String(cause)
  })
})

async function run(pairing: string): Promise<void> {
  status.textContent = 'Connecting…'
  const clara = await connectClara({
    pairing,
    storage: createBrowserDeviceStore(),
    relayWsUrl: import.meta.env.VITE_CLARA_WS_URL,
    onStatus: (next) => {
      status.textContent = next.relayStatus
        ? `Relay: ${next.relayStatus.state}${next.relayStatus.error ? ` — ${next.relayStatus.error}` : ''}`
        : `Connection: ${next.status}`
    },
  })

  status.textContent = 'Connected.'
  const spaces = await clara.spaces.list()
  append(`Spaces: ${spaces.length}`)
  for (const space of spaces) append(`  ${space.name ?? space.id}`)

  const space = spaces.find((candidate) =>
    candidate.projects.some((project) => project.locations.length > 0)
  )
  if (!space) throw new Error('No space with a project location is available.')

  const project = space.projects.find((candidate) => candidate.locations.length > 0)
  if (!project) throw new Error('No project with a location is available.')
  const location = project.locations[0]!

  const sessions = await clara.sessions.list({ space: space.id })
  append(`Sessions in ${space.name ?? space.id}: ${sessions.data.length}`)

  const session = await clara.sessions.create({
    location: { directory: location.directory },
    harnessID: location.harnessID,
  })
  append(`Created session ${session.id}`)

  const harnessID = session.harnessID ?? location.harnessID
  const controller = new AbortController()
  void consume(clara.events.subscribe({ harnessID, signal: controller.signal }))

  await clara.sessions.prompt({ sessionID: session.id, text: 'Hello from the minimal SDK client.' })
  append('Prompt sent.')
}

async function consume(events: AsyncIterable<ClaraEvent>): Promise<void> {
  for await (const event of events) {
    if (
      event.type === 'session.text.delta' ||
      event.type === 'session.text.ended' ||
      event.type === 'session.reasoning.delta' ||
      event.type === 'session.step.started' ||
      event.type === 'session.step.ended'
    ) {
      append(`[${event.type}]`)
    }
  }
}
