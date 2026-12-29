import { Slider } from '@clara/ui/components/slider'
import { Text } from '@clara/ui/components/typography'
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
        <Text weight="medium">Message text size</Text>
        <Text variant="caption" tone="muted" className="mt-0.5">
          Change the size of text in thread messages. This device keeps its own setting.
        </Text>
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
        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="mt-2 flex items-center justify-between"
        >
          <span>Smaller</span>
          <Text
            as="span"
            variant="inherit"
            weight="medium"
            className="text-foreground"
            aria-live="polite"
          >
            {label}
          </Text>
          <span>Larger</span>
        </Text>
      </div>
    </div>
  )
}
