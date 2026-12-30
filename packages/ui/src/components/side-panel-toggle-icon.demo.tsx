import { SidePanelToggleIcon } from './side-panel-toggle-icon'

export default function SidePanelToggleIconDemo() {
  return (
    <div className="flex items-center gap-6">
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon open />
        <span>Open</span>
      </span>
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon open={false} />
        <span>Closed</span>
      </span>
    </div>
  )
}
