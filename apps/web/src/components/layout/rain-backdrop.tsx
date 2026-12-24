import { MatrixRain } from '@/components/start/matrix-rain'
import { useMatrixRain } from '@/features/background/use-matrix-rain'

/** Reads the preference on its own, so toggling the rain never renders the shell. */
export function RainBackdrop({ ambient }: { ambient: boolean }) {
  const { enabled } = useMatrixRain()
  return <MatrixRain enabled={enabled} ambient={ambient} />
}
