import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link2, Mail, MailPlus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AiGroup, Invite, InviteRole } from '@coltex/shared'
import { confirmDialog } from '@/components/confirm'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AdminSelect } from './admin-select'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SelectItem } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api } from '@/lib/api'
import { LinkList } from '@/components/link-list'
import { timeAgo } from '@/lib/format'
import type { SessionUser } from '@/lib/auth'
import { t } from '@/lib/i18n'
import { ROLE_NAME } from '@/lib/roles'

const NO_GROUP = '__none__'

function status(i: Invite): { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' } {
  if (i.usedAt) return { label: t('Accepted'), variant: 'secondary' }
  if (new Date(i.expiresAt) < new Date()) return { label: t('Expired'), variant: 'outline' }
  return { label: t('Pending'), variant: 'default' }
}

export function AdminInvitesPage({ user }: { user: SessionUser }) {
  // Admins invite members into their own team; admins and AI access are the system administrator's to give.
  const isAdmin = user.role === 'admin'
  const [groups, setGroups] = useState<AiGroup[]>([])
  const [aiGroup, setAiGroup] = useState(NO_GROUP)
  useEffect(() => {
    if (isAdmin) api.aiGroups().then(setGroups, () => setGroups([]))
  }, [isAdmin])
  const [invites, setInvites] = useState<Invite[] | null>()
  const [query, setQuery] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InviteRole>('user')
  const [days, setDays] = useState('7')
  const [busy, setBusy] = useState(false)
  /** The invitation whose links are open (the one just created opens by itself). */
  const [linksFor, setLinksFor] = useState<string>()

  const load = useCallback(
    () =>
      api.listInvites().then(
        list => {
          setInvites(list)
          return list
        },
        e => {
          toast.error((e as Error).message)
          setInvites(previous => previous ?? null)
          return undefined
        },
      ),
    [],
  )
  useEffect(() => void load(), [load])

  const create = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const { token } = await api.createInvite({
        email: email.trim() || undefined,
        role: isAdmin ? role : 'user',
        expiresInDays: Number(days),
        aiGroupId: isAdmin && aiGroup !== NO_GROUP ? aiGroup : null,
      })
      setEmail('')
      setQuery('')
      const list = await load()
      setLinksFor(list?.find(i => i.token === token)?.id)
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (i: Invite) => {
    const ok = await confirmDialog({
      title: t('Revoke this invitation?'),
      description: t('The link stops working immediately.'),
      confirmLabel: t('Revoke'),
      destructive: true,
    })
    if (!ok) return
    try {
      await api.revokeInvite(i.id)
      toast.success(t('Invitation revoked'))
    } catch (e) {
      toast.error((e as Error).message)
    }
    await load()
  }

  const term = query.trim().toLowerCase()
  const visible = invites?.filter(i => !term || [
    i.email ?? t('Anyone with the link'), i.usedByEmail, t(ROLE_NAME[i.role] ?? 'Member'), status(i).label,
  ].some(value => value?.toLowerCase().includes(term)))

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card className="h-fit min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailPlus className="size-4 text-primary" /> {t('New invitation')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={create} className="grid grid-cols-1 gap-4">
            <Field>
              <FieldLabel htmlFor="invite-email">{t('Email (optional)')}</FieldLabel>
              <Input id="invite-email" type="email" placeholder="name@university.edu" value={email} onChange={e => setEmail(e.target.value)} />
            </Field>
            <div className={isAdmin ? 'grid grid-cols-2 gap-3' : undefined}>
              {isAdmin && (
                <AdminSelect label={t('Role')} value={role} onChange={v => setRole(v as InviteRole)}>
                  <SelectItem value="user">{t('Member')}</SelectItem>
                  <SelectItem value="manager">{t('Admin')}</SelectItem>
                </AdminSelect>
              )}
              <AdminSelect label={t('Expires')} value={days} onChange={setDays}>
                <SelectItem value="1">{t('In 1 day')}</SelectItem>
                <SelectItem value="7">{t('In 7 days')}</SelectItem>
                <SelectItem value="30">{t('In 30 days')}</SelectItem>
              </AdminSelect>
            </div>
            {isAdmin && (
              <AdminSelect label={t('AI group')} value={aiGroup} onChange={setAiGroup}>
                <SelectItem value={NO_GROUP}>{t('None (no AI agent)')}</SelectItem>
                {groups.map(g => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
              </AdminSelect>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner /> : <Link2 />} {t('Create link')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="@container min-w-0 gap-0 overflow-hidden py-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <h2 className="flex items-baseline gap-2 text-base font-medium">
            {t('Invitations')} <span className="text-sm font-normal text-muted-foreground tabular-nums">{invites?.length}</span>
          </h2>
          <div className="relative w-full @sm:w-60">
            <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input type="search" aria-label={t('Search')} placeholder={t('Search')} value={query}
              onChange={e => setQuery(e.target.value)} className="rounded-md bg-card pl-8" />
          </div>
        </div>
        {!visible?.length ? (
          <div className="flex items-center justify-center gap-2 border-t py-10 text-sm text-muted-foreground">
            {invites === null ? (
              <Button variant="outline" onClick={() => void load()}>{t('Try again')}</Button>
            ) : !visible ? <Spinner /> : <><Mail className="size-4" /> {term ? t('No results') : t('No invitations yet.')}</>}
          </div>
        ) : (
          <Table>
            <TableHeader className="@max-sm:sr-only">
              <TableRow className="border-t bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">{t('For')}</TableHead>
                <TableHead className="w-[16%] @max-lg:hidden">{t('Role')}</TableHead>
                <TableHead className="w-[16%] @max-sm:hidden">{t('Status')}</TableHead>
                <TableHead className="w-[18%] @max-2xl:hidden">{t('Created')}</TableHead>
                <TableHead className="w-28 @max-lg:w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map(i => {
                const s = status(i)
                const badge = <Badge variant={s.variant}>{s.label}</Badge>
                const detail = i.usedAt
                  ? i.usedByEmail && i.usedByEmail === i.email ? null : t('Used by {email}', { email: i.usedByEmail ?? t('a deleted user') })
                  : t('Expires {when}', { when: timeAgo(i.expiresAt) })
                return (
                  <TableRow key={i.id}>
                    <TableCell className="py-3 pl-4 whitespace-normal">
                      <div className="min-w-0 wrap-anywhere">
                        <div className="font-medium">{i.email ?? t('Anyone with the link')}</div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="@lg:hidden">{t(ROLE_NAME[i.role] ?? 'Member')}</span>
                          <span className="@sm:hidden">{badge}</span>
                          {detail && <span>{detail}</span>}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="@max-lg:hidden">{t(ROLE_NAME[i.role] ?? 'Member')}</TableCell>
                    <TableCell className="@max-sm:hidden">{badge}</TableCell>
                    <TableCell className="text-muted-foreground @max-2xl:hidden">{timeAgo(i.createdAt)}</TableCell>
                    <TableCell className="pr-3">
                      <div className="flex items-center justify-end gap-0.5">
                        {i.token && (
                          <Popover open={linksFor === i.id} onOpenChange={open => setLinksFor(open ? i.id : undefined)}>
                            <PopoverTrigger asChild>
                              <Button variant="ghost" size="sm" aria-label={t('Invitation link')}>
                                <Link2 /> <span className="@max-lg:hidden">{t('Link')}</span>
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="grid w-[30rem] max-w-[calc(100vw-2rem)] gap-2">
                              <p className="text-sm font-medium">{t('Invitation link')}</p>
                              <LinkList format={base => `${base}/#/invite/${i.token}`} copiedMessage={t('Invitation link copied')} />
                            </PopoverContent>
                          </Popover>
                        )}
                        {!i.usedAt && (
                          <Button variant="ghost" size="icon-sm" onClick={() => void revoke(i)} aria-label={t('Revoke')}>
                            <Trash2 />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  )
}
