import { toast } from '@clara/ui/components/sonner'
import { errorMessage } from '@/lib/errors'

/** Show the real reason deleting one thread failed. */
export function showDeleteThreadFailureToast(cause: unknown): void {
  toast.error('Could not delete the thread', { description: errorMessage(cause) })
}
