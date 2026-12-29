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
    </div>
  )
}
