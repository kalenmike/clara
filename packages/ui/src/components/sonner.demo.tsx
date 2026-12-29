import { Button } from './button'
import { Toaster, toast } from './sonner'

export default function SonnerDemo() {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => toast('Thread archived')}>
          Default toast
        </Button>
        <Button variant="outline" onClick={() => toast.success('Changes saved')}>
          Success toast
        </Button>
        <Button variant="outline" onClick={() => toast.error('Connection failed')}>
          Error toast
        </Button>
      </div>
      <Toaster position="bottom-right" />
    </>
  )
}
