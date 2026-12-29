import { Notice } from './notice'

export default function NoticeDemo() {
  return (
    <div className="flex flex-col gap-2">
      <Notice tone="neutral" title="Scheduled">
        The backup runs every night at 02:00.
      </Notice>
      <Notice tone="info" title="Update available">
        Clara 0.4.2 is ready to install.
      </Notice>
      <Notice tone="success" title="Adapter paired">
        The OpenCode adapter is connected.
      </Notice>
      <Notice tone="warning" title="Relay offline">
        Remote devices cannot reach this hub right now.
      </Notice>
      <Notice tone="danger" title="Connection lost">
        The hub stopped responding to this client.
      </Notice>
    </div>
  )
}
