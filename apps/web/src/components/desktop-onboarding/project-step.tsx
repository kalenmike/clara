import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import type { FirstProject } from '@clara/sdk-onboarding'
import { useProjectSetup } from '@clara/sdk-onboarding/react'
import { useClara } from '@clara/sdk-react'
import { Button } from '@clara/ui/components/button'
import { DeviceFolderInput } from '@/components/spaces/device-folder-input'
import { harnessHostID } from '@/features/projects/project-devices'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { useStartThread } from '@/features/threads/use-start-thread'
import { spaceHomePath } from '@/lib/routes'
import { SetupCard } from './setup-card'

/** Pick the first folder to work in, then open a thread there. */
export function ProjectStep({ onSkip }: { onSkip: () => void }) {
  const clara = useClara()
  const queryClient = useQueryClient()
  const harness = useHarnesses().data?.find((item) => item.online)
  const { setup, busy, error } = useProjectSetup({ client: () => clara.client })
  const [directory, setDirectory] = useState('')
  const [created, setCreated] = useState<FirstProject>()

  useEffect(() => {
    // An adapter connected a moment ago, after this list may have been read.
    void queryClient.invalidateQueries({ queryKey: queryKeys.harnesses })
  }, [queryClient])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const project = await setup.create({ directory })
    if (!project) return
    await queryClient.invalidateQueries({ queryKey: queryKeys.spaces })
    setCreated(project)
  }

  return (
    <div data-clara-desktop-onboarding="project">
      <SetupCard
        title="Choose a project folder"
        description="Your coding agent works inside a folder, such as one of your code projects. You can add more later."
        error={error}
      >
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <DeviceFolderInput
            id="first-project"
            hostID={harness && harnessHostID(harness)}
            value={directory}
            onChange={setDirectory}
          />
          <div className="space-y-2">
            <Button
              type="submit"
              className="w-full"
              disabled={busy || created !== undefined || !directory.trim()}
            >
              {busy || created ? 'Opening…' : 'Open project'}
            </Button>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="w-full text-muted-foreground"
              disabled={busy || created !== undefined}
              onClick={onSkip}
            >
              Skip for now
            </Button>
          </div>
        </form>
        {created && <OpenFirstThread project={created} />}
      </SetupCard>
    </div>
  )
}

/** Leaves setup for a new thread, or the Space when no harness can start one. */
function OpenFirstThread({ project: { space, harnessID } }: { project: FirstProject }) {
  const navigate = useNavigate()
  const location = space.projects[0]?.locations.find((item) => item.harnessID === harnessID)
  const { startThread } = useStartThread({ spaceID: space.id, space, location })
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void startThread().then((thread) => {
      if (!thread) navigate(spaceHomePath(space.id), { replace: true })
    })
  }, [navigate, space.id, startThread])

  return null
}
