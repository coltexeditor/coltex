import { toast } from 'sonner'
import { api, ApiError } from './api.ts'
import { plural, t } from './i18n.ts'

export async function decideChanges(
  projectId: string,
  decision: 'accept' | 'reject',
  target: { docId?: string; ids?: string[] },
  reload: () => Promise<void>,
) {
  const undoAction = (undoId: string) => ({
    label: t('Undo'),
    onClick: async () => {
      try {
        await api.undoDecision(projectId, undoId)
        await reload()
      } catch (e) {
        if (e instanceof ApiError && e.reviewOutcome) await reload().catch(() => {})
        toast.error((e as Error).message)
      }
    },
  })
  try {
    const { count, undoId } = await api.decideChanges(projectId, decision, target)
    toast.success(
      decision === 'accept'
        ? plural(count, 'Accepted {n} change', 'Accepted {n} changes')
        : plural(count, 'Rejected {n} change', 'Rejected {n} changes'),
      undoId ? { action: undoAction(undoId) } : undefined,
    )
    await reload()
  } catch (e) {
    const outcome = e instanceof ApiError && e.reviewOutcome
    if (outcome) await reload().catch(() => {})
    // Never retry a bulk decision. A published group can already be live
    // even though the server could not confirm its durability.
    toast.error((e as Error).message, outcome && outcome.applied && outcome.undoId
      ? { action: undoAction(outcome.undoId), duration: Infinity } : undefined)
  }
}
