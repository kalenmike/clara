import { useState } from 'react'
import { Slider } from './slider'

export default function SliderDemo() {
  const [volume, setVolume] = useState([40])
  const [range, setRange] = useState([20, 80])

  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-body">
          <span className="font-medium">Volume</span>
          <span className="text-muted-foreground">{volume[0]}%</span>
        </div>
        <Slider value={volume} onValueChange={setVolume} aria-label="Volume" />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between text-body">
          <span className="font-medium">Range</span>
          <span className="text-muted-foreground">
            {range[0]} – {range[1]}
          </span>
        </div>
        <Slider value={range} onValueChange={setRange} min={0} max={100} aria-label="Range" />
      </div>
    </div>
  )
}
