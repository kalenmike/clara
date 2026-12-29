import { Button } from './button'
import { toast } from './sonner'

export default function SonnerDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        onClick={() =>
          toast('Thread archived', { description: 'Restore it from the archive at any time.' })
        }
      >
        Default toast
      </Button>
      <Button variant="outline" onClick={() => toast.success('Changes saved')}>
        Success toast
      </Button>
      <Button variant="outline" onClick={() => toast.error('Connection failed')}>
        Error toast
      </Button>
      <Button variant="outline" onClick={() => toast('Backup finished', { duration: 8000 })}>
        Long toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.promise(new Promise((resolve) => setTimeout(resolve, 2000)), {
            loading: 'Saving changes…',
            success: 'Changes saved',
            error: 'Could not save changes',
          })
        }
      >
        Promise toast
      </Button>
    </div>
  )
}
