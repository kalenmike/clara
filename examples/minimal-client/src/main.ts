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
  const projects = await clara.projects.list()
  append(`Projects: ${projects.length}`)
  for (const project of projects) append(`  ${project.name ?? project.id}`)

  const project = projects.find((candidate) => candidate.workspaces.length > 0)
  if (!project) throw new Error('No project with a workspace is available.')

  const workspace = project.workspaces[0]
  const sessions = await clara.sessions.list({ project: project.id })
  append(`Sessions in ${project.name ?? project.id}: ${sessions.data.length}`)

  const session = await clara.sessions.create({
    location: { directory: workspace.directory },
    harnessID: workspace.harnessID,
  })
  append(`Created session ${session.id}`)

  const harnessID = session.harnessID ?? workspace.harnessID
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
