import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Camera, Check, History, KeyRound, Mail, ShieldCheck, Trash2, User } from 'lucide-react'
import { toast } from 'sonner'
import { AVATAR_SIZE, passwordProblem } from '@coltex/shared'
import { PasswordInput } from '@/components/auth/PasswordInput'
import { PasswordStrength } from '@/components/auth/PasswordStrength'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { UserAvatar } from '@/components/user-avatar'
import { SignInList } from '@/components/sign-in-list'
import { TwoFactorCard } from './two-factor'
import { api, bytesToBase64 } from '@/lib/api'
import { authClient, type SessionUser } from '@/lib/auth'
import { avatarUrl, defaultHue, hueColor, showOwnAvatarHue, showOwnPhoto, useAvatarHues } from '@/lib/avatar-colors'
import { authErrorText } from '@/lib/auth-errors'
import { t } from '@/lib/i18n'
import { ROLE_NAME } from '@/lib/roles'
import { cn } from '@/lib/utils'

/** Crop and downsample locally so the original photo never leaves the device. */
async function readPhoto(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 ** 2) throw new Error()
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = AVATAR_SIZE
    const ctx = canvas.getContext('2d')!
    const size = Math.min(image.width, image.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
    const pixels = ctx.getImageData(0, 0, AVATAR_SIZE, AVATAR_SIZE).data
    return bytesToBase64(pixels)
  } finally {
    image.close()
  }
}

function PhotoPicker({ id, name }: { id: string; name: string }) {
  useAvatarHues()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const change = async (file?: File) => {
    setBusy(true)
    try {
      const pixels = file ? await readPhoto(file).catch(() => { throw new Error(t('Choose a PNG, JPEG or WebP up to 10 MB.')) }) : null
      const { photo } = await api.setAvatar(pixels)
      showOwnPhoto(id, photo)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const hasPhoto = !!avatarUrl(id)
  const label = hasPhoto ? t('Change photo') : t('Upload photo')
  const pick = () => input.current?.click()
  const avatar = (
    <button type="button" className="group relative block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
      disabled={busy} aria-label={label} aria-busy={busy} onClick={hasPhoto ? undefined : pick}>
      <UserAvatar id={id} name={name} className="size-16 transition-opacity group-hover:opacity-85" />
      <span className="absolute -right-0.5 -bottom-0.5 grid size-6 place-items-center rounded-full border bg-card text-foreground shadow-xs ring-2 ring-card transition-colors group-hover:text-primary">
        {busy ? <Spinner className="size-3.5" /> : <Camera className="size-3.5" />}
      </span>
    </button>
  )
  return (
    <div data-setting="photo" className="shrink-0 rounded-full">
      <input type="file" hidden ref={input} accept="image/png,image/jpeg,image/webp" onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void change(file)
      }} />
      <Tooltip>
        <DropdownMenu>
          <TooltipTrigger asChild>
            {hasPhoto ? <DropdownMenuTrigger asChild>{avatar}</DropdownMenuTrigger> : avatar}
          </TooltipTrigger>
          {hasPhoto && (
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={pick}><Camera />{t('Change photo')}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => void change()}><Trash2 />{t('Remove photo')}</DropdownMenuItem>
            </DropdownMenuContent>
          )}
        </DropdownMenu>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** The hues offered for avatars: around the wheel, each dark enough for white initials. */
const AVATAR_HUES = [0, 25, 45, 90, 145, 170, 190, 215, 240, 265, 290, 325]

/** The person's avatar (and cursor) colour: the one made from their id, or one they pick; saved at once. */
function AvatarColorPicker({ user }: { user: SessionUser }) {
  // undefined while loading; null: the one made from their id.
  const [hue, setHue] = useState<number | null>()

  useEffect(() => {
    api.preferences().then(p => setHue(p.avatarHue), () => setHue(null))
  }, [])

  const choose = (next: number | null) => {
    const before = hue ?? null
    setHue(next)
    showOwnAvatarHue(user.id, next)
    api.setPreferences({ avatarHue: next }).catch((e: Error) => {
      setHue(before)
      showOwnAvatarHue(user.id, before)
      toast.error(e.message)
    })
  }

  const swatch = (value: number | null, label?: string) => {
    const selected = hue === value
    return (
      <button
        key={value ?? 'auto'}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={label ?? `${value}°`}
        disabled={hue === undefined}
        onClick={() => choose(value)}
        className={cn(
          'flex h-8 items-center gap-2 rounded-full border-2 border-transparent transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          selected && 'border-primary',
          label ? 'pr-3 pl-0.5' : 'w-8 justify-center',
        )}
      >
        <span className="flex size-6 items-center justify-center rounded-full text-white" style={{ background: hueColor(value ?? defaultHue(user.id)) }}>
          {selected && <Check className="size-3.5" />}
        </span>
        {label && <span className="text-sm">{label}</span>}
      </button>
    )
  }

  return (
    <div role="radiogroup" aria-labelledby="settings-avatar-colour" className="flex flex-wrap items-center gap-1">
      {swatch(null, t('Automatic'))}
      {AVATAR_HUES.map(h => swatch(h))}
    </div>
  )
}

function ProfileCard({ user }: { user: SessionUser }) {
  const [name, setName] = useState(user.name)
  const [busy, setBusy] = useState(false)
  const changed = name.trim() !== user.name && name.trim() !== ''

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { error } = await authClient.updateUser({ name: name.trim() })
    setBusy(false)
    if (error) return void toast.error(error.message ?? 'Could not save your name')
    toast.success(t('Name updated'))
  }

  return (
    <Card data-setting="profile">
      <form onSubmit={save} className="contents">
        <CardHeader>
          <CardTitle>{t('Profile')}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-5 flex items-center gap-3">
            <PhotoPicker id={user.id} name={name || user.name} />
            <div className="grid min-w-0 grid-cols-1 gap-1 text-sm wrap-anywhere">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {user.name}
                <Badge variant="secondary" className="h-auto max-w-full rounded-lg whitespace-normal">
                  {user.role === 'admin' && <ShieldCheck />}
                  {t(ROLE_NAME[user.role ?? 'user'] ?? 'Member')}
                </Badge>
              </div>
              <span className="text-muted-foreground">{user.email}</span>
            </div>
          </div>
          <FieldGroup>
            <Field data-setting="name">
              <FieldLabel htmlFor="settings-name">{t('Name')}</FieldLabel>
              <InputGroup>
                <InputGroupInput id="settings-name" autoComplete="name" required value={name} onChange={e => setName(e.target.value)} />
                <InputGroupAddon>
                  <User />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <Field data-setting="email" data-disabled>
              <FieldLabel htmlFor="settings-email">{t('Email')}</FieldLabel>
              <InputGroup data-disabled>
                <InputGroupInput id="settings-email" value={user.email} readOnly disabled />
                <InputGroupAddon>
                  <Mail />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <Field data-setting="colour">
              <FieldLabel id="settings-avatar-colour">{t('Avatar colour')}</FieldLabel>
              <AvatarColorPicker user={user} />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-auto justify-end border-t">
          <Button type="submit" disabled={!changed || busy}>
            {busy && <Spinner />}
            {t('Save')}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

function PasswordCard() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [revoke, setRevoke] = useState(true)
  const [busy, setBusy] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const problem = passwordProblem(next)
    if (problem) return void toast.error(authErrorText(problem))
    if (next !== confirm) return void toast.error(authErrorText('Passwords do not match'))
    setBusy(true)
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: revoke })
    setBusy(false)
    if (error) {
      const message = error.code === 'INVALID_PASSWORD' ? 'The current password is wrong' : (error.message ?? 'Could not change the password')
      return void toast.error(authErrorText(message))
    }
    setCurrent('')
    setNext('')
    setConfirm('')
    toast.success(revoke ? t('Password changed. Other devices were signed out.') : t('Password changed'))
  }

  return (
    <Card data-setting="password">
      <form onSubmit={save} className="contents">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-muted-foreground" /> {t('Password')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="settings-current">{t('Current password')}</FieldLabel>
              <PasswordInput id="settings-current" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="settings-new">{t('New password')}</FieldLabel>
              <PasswordInput id="settings-new" autoComplete="new-password" required value={next} onChange={e => setNext(e.target.value)} />
              <PasswordStrength password={next} />
            </Field>
            <Field>
              <FieldLabel htmlFor="settings-confirm">{t('Confirm password')}</FieldLabel>
              <PasswordInput id="settings-confirm" autoComplete="new-password" required value={confirm} onChange={e => setConfirm(e.target.value)} />
            </Field>
            <div className="flex items-center gap-2">
              <Checkbox id="settings-revoke" checked={revoke} onCheckedChange={v => setRevoke(v === true)} />
              <Label htmlFor="settings-revoke" className="font-normal">
                {t('Sign out on my other devices')}
              </Label>
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-auto justify-end border-t">
          <Button type="submit" disabled={busy || !current || !next}>
            {busy && <Spinner />}
            {t('Change password')}
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

export function AccountSettingsPage({ user }: { user: SessionUser }) {
  const loadSignIns = useCallback((page: number) => api.mySignIns(page), [])
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="grid min-w-0 gap-4">
        <ProfileCard user={user} />
        <TwoFactorCard user={user} />
      </div>
      <PasswordCard />
      <Card className="col-span-full gap-0 overflow-hidden pb-0">
        <CardHeader data-setting="activity" className="pb-4">
          <CardTitle className="flex items-center gap-2">
            <History className="size-4 text-muted-foreground" /> {t('Sign-in activity')}
          </CardTitle>
        </CardHeader>
        <SignInList load={loadSignIns} />
      </Card>
    </div>
  )
}
