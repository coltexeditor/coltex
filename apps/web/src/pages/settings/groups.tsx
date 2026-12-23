import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Check, ChevronRight, Crown, Ellipsis, FileText, FolderOpen, LogOut, Pencil, Plus, Trash2, UserMinus, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import type { Group, GroupMember } from '@coltex/shared'
import { confirmDialog } from '@/components/confirm'
import { PersonPicker } from '@/components/person-picker'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { UserAvatar } from '@/components/user-avatar'
import { api } from '@/lib/api'
import type { SessionUser } from '@/lib/auth'
import { plural, t } from '@/lib/i18n'

/** A group's name, for a new group or a new name. */
function NameDialog({ open, title, initial, onOpenChange, onSave }: { open: boolean; title: string; initial: string; onOpenChange: (o: boolean) => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setName(initial)
  }, [open, initial])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSave(name.trim())
      onOpenChange(false)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-lg sm:max-w-[28rem]" aria-describedby={initial ? undefined : 'create-group-description'}>
        <form onSubmit={e => void submit(e)} className="grid gap-5 [&_[data-slot=button]]:rounded-md">
          <DialogHeader className="gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2">
              <Users className="size-4.5 text-primary" /> {title}
            </DialogTitle>
            {!initial && <DialogDescription id="create-group-description">{t('Next, invite members by name or email.')}</DialogDescription>}
          </DialogHeader>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="group-name">{t('Name of the group')}</Label>
              <span className="text-xs tabular-nums text-muted-foreground">{name.length} / 80</span>
            </div>
            <Input id="group-name" autoFocus required maxLength={80} className="h-9 rounded-md" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <DialogFooter className="flex-row justify-end rounded-b-lg bg-transparent py-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner />} {initial ? t('Save') : t('Create group')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const groupMenu = 'w-max min-w-44 max-w-[calc(100dvw-1rem)]'

function GroupRow({ group, me, open, onOpenChange, reload }: {
  group: Group
  me: string
  open: boolean
  onOpenChange: (open: boolean) => void
  reload: () => Promise<void>
}) {
  const owner = group.role === 'owner'
  const [text, setText] = useState('')
  const [renaming, setRenaming] = useState(false)
  const exclude = useMemo(() => new Set(group.members.map(m => m.userId)), [group.members])
  const joined = group.members.filter(m => m.status === 'joined')
  const pending = group.members.length - joined.length

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn()
      if (done) toast.success(done)
      await reload()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const leave = async () => {
    const ok = await confirmDialog({
      title: t('Leave {group}?', { group: group.name }),
      description: t('You lose the projects shared with this group, unless you were added to them on your own.'),
      confirmLabel: t('Leave'),
      destructive: true,
    })
    if (ok) await run(() => api.removeFromGroup(group.id, me), t('You left {group}', { group: group.name }))
  }

  const remove = async () => {
    const ok = await confirmDialog({
      title: t('Delete {group}?', { group: group.name }),
      description: t('Its members lose the projects shared with it, unless they were added to them on their own.'),
      confirmLabel: t('Delete'),
      destructive: true,
    })
    if (ok) await run(() => api.deleteGroup(group.id), t('Deleted {group}', { group: group.name }))
  }

  const removeMember = async (m: GroupMember) => {
    if (m.status === 'invited') return run(() => api.removeFromGroup(group.id, m.userId), t('Invitation withdrawn'))
    const ok = await confirmDialog({
      title: t('Remove {name}?', { name: m.name }),
      description: t('They lose the projects shared with this group, unless they were added to them on their own.'),
      confirmLabel: t('Remove'),
      destructive: true,
    })
    if (ok) await run(() => api.removeFromGroup(group.id, m.userId), t('Removed {name}', { name: m.name }))
  }

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="min-w-0">
      <div className="flex items-center gap-2 px-3 sm:px-5">
        <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-3 rounded-md py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Users className="size-4.5" />
          </span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-semibold group-hover:text-primary" title={group.name}>{group.name}</span>
            <span className="text-xs text-muted-foreground">
              {plural(joined.length, '{n} member', '{n} members')}
              {pending > 0 && <> · {t('Invited')} {pending}</>}
            </span>
          </span>
          {!open && joined.length > 1 && (
            <span className="hidden -space-x-1.5 sm:flex" aria-hidden>
              {joined.slice(0, 4).map(m => <UserAvatar key={m.userId} id={m.userId} name={m.name} className="size-6 ring-2 ring-card" />)}
            </span>
          )}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        </CollapsibleTrigger>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t('Actions for {name}', { name: group.name })}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={groupMenu}>
            {owner && (
              <DropdownMenuItem onSelect={() => setRenaming(true)}>
                <Pencil /> {t('Rename')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => void leave()}>
              <LogOut /> {t('Leave group')}
            </DropdownMenuItem>
            {owner && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => void remove()}>
                  <Trash2 /> {t('Delete group')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CollapsibleContent className="grid min-w-0 gap-3 px-3 pb-4 sm:px-5">
        {owner && (
          <PersonPicker
            value={text}
            onChange={setText}
            required={false}
            exclude={exclude}
            placeholder={t('Invite someone by name or email')}
            onPick={p => {
              if (p.kind !== 'user') return
              setText('')
              void run(() => api.inviteToGroup(group.id, p.user.id), t('Invited {name}', { name: p.user.name }))
            }}
          />
        )}
        <div className="grid gap-1">
          {group.members.map(m => (
            <div key={m.userId} className="flex items-center gap-3 rounded-lg px-1 py-1.5">
              <UserAvatar id={m.userId} name={m.name} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {m.name}
                  {m.userId === me && <span className="font-normal text-muted-foreground"> {t('(you)')}</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">{m.email}</div>
              </div>
              {m.status === 'invited' ? <Badge variant="outline">{t('Invited')}</Badge> : m.role === 'owner' && <Badge>{t('Owner')}</Badge>}
              {owner && m.userId !== me && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t('Actions for {name}', { name: m.name })}>
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className={groupMenu}>
                    {m.status === 'joined' && (
                      <DropdownMenuItem onSelect={() => void run(() => api.setGroupRole(group.id, m.userId, m.role === 'owner' ? 'member' : 'owner'))}>
                        <Crown /> {m.role === 'owner' ? t('Make member') : t('Make owner')}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem variant="destructive" onSelect={() => void removeMember(m)}>
                      <UserMinus /> {m.status === 'invited' ? t('Withdraw invitation') : t('Remove')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          ))}
        </div>
      </CollapsibleContent>
      <NameDialog
        open={renaming}
        onOpenChange={setRenaming}
        title={t('Rename group')}
        initial={group.name}
        onSave={async name => {
          await api.renameGroup(group.id, name)
          await reload()
        }}
      />
    </Collapsible>
  )
}

/** Settings → Groups: the groups someone is in, invitations to answer, and new groups. */
export function GroupsSettingsPage({ user }: { user: SessionUser }) {
  const [groups, setGroups] = useState<Group[]>()
  const [creating, setCreating] = useState(false)
  const [expanded, setExpanded] = useState<string | null>()

  const reload = useCallback(async () => {
    setGroups(await api.myGroups())
  }, [])
  useEffect(() => {
    reload().catch(err => toast.error((err as Error).message))
  }, [reload])

  const answer = async (g: Group, accept: boolean) => {
    try {
      if (accept) {
        await api.acceptGroup(g.id)
        setExpanded(g.id)
      } else await api.removeFromGroup(g.id, user.id)
      toast.success(accept ? t('You joined {group}', { group: g.name }) : t('Invitation declined'))
      await reload()
    } catch (err) {
      toast.error((err as Error).message)
    }
  }

  const invitations = groups?.filter(g => g.status === 'invited') ?? []
  const joined = groups?.filter(g => g.status === 'joined') ?? []

  const active = expanded === null ? null : joined.find(g => g.id === expanded)?.id ?? joined[0]?.id
  const create = <Button onClick={() => setCreating(true)}><Plus /> {t('Create group')}</Button>
  const purpose = t('Invite collaborators once, then choose the group when sharing a project. Administrators can also share templates with groups.')

  return (
    <div data-setting="groups" className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5 sm:pt-3">
      {!groups ? (
        <Skeleton className="h-48" />
      ) : groups.length === 0 ? (
        <Empty className="min-h-[min(65dvh,36rem)] gap-5 px-2">
          <EmptyHeader className="max-w-md gap-2.5">
            <div aria-hidden className="mb-3 flex items-center justify-center">
              <span className="-mr-1 grid size-11 -rotate-12 place-items-center rounded-xl border bg-card text-muted-foreground">
                <FolderOpen className="size-5" />
              </span>
              <span className="z-10 grid size-14 -translate-y-1 place-items-center rounded-2xl bg-primary/10 text-primary ring-4 ring-background">
                <Users className="size-7" />
              </span>
              <span className="-ml-1 grid size-11 rotate-12 place-items-center rounded-xl border bg-card text-muted-foreground">
                <FileText className="size-5" />
              </span>
            </div>
            <EmptyTitle className="text-xl font-semibold">{t('Share projects with a group')}</EmptyTitle>
            <EmptyDescription>{purpose}</EmptyDescription>
          </EmptyHeader>
          {create}
        </Empty>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <p className="min-w-0 flex-[1_1_20rem] text-sm leading-relaxed text-muted-foreground">{purpose}</p>
          {create}
        </div>
      )}
      {invitations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Invitations')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {invitations.map(g => (
              <div key={g.id} className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 [&>div]:min-w-24">
                <Users className="size-4 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{g.name}</div>
                  {g.invitedBy && <div className="truncate text-xs text-muted-foreground">{t('Invited by {name}', { name: g.invitedBy.name })}</div>}
                </div>
                <Button size="sm" variant="outline" onClick={() => void answer(g, false)}>
                  <X /> {t('Decline')}
                </Button>
                <Button size="sm" onClick={() => void answer(g, true)}>
                  <Check /> {t('Join')}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {joined.length > 0 && (
        <Card className="divide-y gap-0 overflow-visible py-0">
          {joined.map(g => (
            <GroupRow key={g.id} group={g} me={user.id} open={active === g.id}
              onOpenChange={open => setExpanded(open ? g.id : null)} reload={reload} />
          ))}
        </Card>
      )}
      <NameDialog
        open={creating}
        onOpenChange={setCreating}
        title={t('Create group')}
        initial=""
        onSave={async name => {
          const group = await api.createGroup(name)
          setExpanded(group.id)
          await reload()
        }}
      />
    </div>
  )
}
