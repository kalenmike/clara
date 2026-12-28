import { Slider } from '@clara/ui/components/slider'
import {
  MESSAGE_TEXT_SIZE_LABELS,
  MESSAGE_TEXT_SIZES,
  messageTextSizeAt,
  messageTextSizeIndex,
} from '@/features/chat/message-text-size'
import { useMessageTextSize } from '@/features/chat/use-message-text-size'

/** A five-stop reading size, centered on the current default. */
export function MessageTextSizeControl() {
  const { size, setSize } = useMessageTextSize()
  const label = MESSAGE_TEXT_SIZE_LABELS[size]

  return (
    <div id="setting-message-text-size" className="space-y-2">
      <div>
        <div className="text-sm font-medium">Message text size</div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Change the size of text in thread messages. This device keeps its own setting.
        </p>
      </div>
      <div>
        <Slider
          value={[messageTextSizeIndex(size)]}
          min={0}
          max={MESSAGE_TEXT_SIZES.length - 1}
          step={1}
          onValueChange={([value]) => {
            if (typeof value === 'number') setSize(messageTextSizeAt(value))
          }}
          aria-label={`Message text size: ${label}`}
        />
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>Smaller</span>
          <span aria-live="polite" className="font-medium text-foreground">
            {label}
          </span>
          <span>Larger</span>
        </div>
      </div>
    </div>
  )
}
