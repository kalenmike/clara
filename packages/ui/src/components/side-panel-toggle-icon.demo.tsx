import { SidePanelToggleIcon } from './side-panel-toggle-icon'

export default function SidePanelToggleIconDemo() {
  return (
    <div className="flex items-center gap-6">
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon open />
        <span>Right open</span>
      </span>
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon open={false} />
        <span>Right closed</span>
      </span>
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon side="left" open />
        <span>Left open</span>
      </span>
      <span className="flex items-center gap-2 text-body">
        <SidePanelToggleIcon side="left" open={false} />
        <span>Left closed</span>
      </span>
    </div>
  )
}
