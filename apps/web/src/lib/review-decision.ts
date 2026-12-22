import { toast } from 'sonner'
import { api } from './api.ts'
import { plural, t } from './i18n.ts'

export async function decideChanges(
  projectId: string,
  decision: 'accept' | 'reject',
  target: { docId?: string; ids?: string[] },
  reload: () => Promise<void>,
) {
  try {
    const { count, undoId } = await api.decideChanges(projectId, decision, target)
    // Every decision can be taken back for a while: a misclick shouldn't need the history.
    toast.success(
      decision === 'accept'
        ? plural(count, 'Accepted {n} change', 'Accepted {n} changes')
        : plural(count, 'Rejected {n} change', 'Rejected {n} changes'),
      undoId
        ? {
            action: {
              label: t('Undo'),
              onClick: async () => {
                try {
                  await api.undoDecision(projectId, undoId)
                  await reload()
                } catch (e) {
                  toast.error((e as Error).message)
                }
              },
            },
          }
        : undefined,
    )
    await reload()
  } catch (e) {
    toast.error((e as Error).message)
  }
}
