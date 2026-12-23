import type { PanelHarness } from '@clara/shared-types'
import type { HarnessAdaptersState } from '../lib/use-harness-adapters.ts'
import { ConfirmDialog } from './confirm-dialog.tsx'
import { Notice } from './primitives.tsx'

/** Errors, update progress, and the last connection test for paired adapters. */
export function HarnessAdapterNotices({ adapters }: { adapters: HarnessAdaptersState }) {
  return (
    <>
      {adapters.error ? <Notice tone="danger">{adapters.redact(adapters.error)}</Notice> : null}
      {adapters.update ? (
        <Notice tone="warning">
          {adapters.redact(
            `Updating ${adapters.update.kind} from v${adapters.update.from} to v${adapters.update.to}. The adapter will restart and reconnect.`
          )}
        </Notice>
      ) : null}
      {adapters.updateFailure ? (
        <Notice tone="danger">
          {adapters.redact(adapters.updateFailure.message)}
          {adapters.repair ? (
            <div className="mt-1 break-all font-mono text-[10px] text-foreground">
              {adapters.repair}
            </div>
          ) : null}
        </Notice>
      ) : null}
      {adapters.test ? (
        <Notice tone={adapters.test.ok ? 'warning' : 'danger'}>
          {adapters.test.ok ? (
            `Connection ok${adapters.test.version ? ` · ${adapters.test.version}` : ''} · ${adapters.test.latencyMs} ms`
          ) : adapters.testCopy ? (
            <>
              <div>{adapters.redact(adapters.testCopy.title)}</div>
              {adapters.testCopy.detail ? (
                <div className="mt-0.5 font-mono text-[10px] text-foreground">
                  {adapters.redact(adapters.testCopy.detail)}
                </div>
              ) : null}
            </>
          ) : (
            adapters.redact(`${adapters.test.message ?? adapters.test.code}`)
          )}
        </Notice>
      ) : null}
    </>
  )
}

/** Forget, delete, and update confirmations for one adapter at a time. */
export function HarnessAdapterConfirms({
  adapters,
  forgetHarness,
  deleteHarness,
  onForgetDone,
  onDeleteDone,
}: {
  adapters: HarnessAdaptersState
  forgetHarness?: PanelHarness
  deleteHarness?: PanelHarness
  onForgetDone: () => void
  onDeleteDone: () => void
}) {
  return (
    <>
      <ConfirmDialog
        open={forgetHarness != null}
        title={forgetHarness ? `Forget "${forgetHarness.label}"?` : ''}
        description="This revokes the adapter credential and disconnects it. Its identity and Clara metadata stay, so you can pair it again or delete it permanently."
        confirmLabel="Forget"
        pendingLabel="Forgetting…"
        pending={forgetHarness != null && adapters.pending === `forget:${forgetHarness.id}`}
        danger
        onOpenChange={(open) => {
          if (!open) onForgetDone()
        }}
        onConfirm={() => {
          if (!forgetHarness) return
          void adapters.forget(forgetHarness).finally(onForgetDone)
        }}
      />
      <ConfirmDialog
        open={deleteHarness != null}
        title={deleteHarness ? `Delete "${deleteHarness.label}"?` : ''}
        description="This permanently removes the forgotten adapter and its Clara metadata. Pair it again to reconnect."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={deleteHarness != null && adapters.pending === `delete:${deleteHarness.id}`}
        danger
        onOpenChange={(open) => {
          if (!open) onDeleteDone()
        }}
        onConfirm={() => {
          if (!deleteHarness) return
          void adapters.purge(deleteHarness).finally(onDeleteDone)
        }}
      />
      <ConfirmDialog
        open={adapters.updateTarget != null}
        title={
          adapters.updateTarget
            ? `Update "${adapters.updateTarget.connection.label}" to v${adapters.updateTarget.to}?`
            : ''
        }
        description={
          adapters.updateTarget
            ? `The adapter restarts from v${adapters.updateTarget.connection.adapterVersion ?? 'unknown'} to v${adapters.updateTarget.to}. Active runs on Claude Code or Pi may be interrupted; OpenCode threads stay in the harness. The adapter must reconnect to the hub when it is done.`
            : ''
        }
        confirmLabel="Update"
        pendingLabel="Updating…"
        pending={
          adapters.updateTarget != null &&
          adapters.pending === `update:${adapters.updateTarget.connection.id}`
        }
        onOpenChange={(open) => {
          if (!open) adapters.setUpdateTarget(null)
        }}
        onConfirm={() => {
          if (adapters.updateTarget) void adapters.runUpdate(adapters.updateTarget.connection)
        }}
      />
    </>
  )
}
