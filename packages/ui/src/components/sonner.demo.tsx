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
      <Toaster position="bottom-right" />
    </>
  )
}
