import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import type { CreatedGitToken } from '@coltex/shared'
import { CreateTokenDialog, NewToken, TokenList, useTokens } from '@/components/access-tokens'
import { GitLogo } from '@/components/service-icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { t } from '@/lib/i18n'
import { ServiceHeader } from './service-header'

/** Personal access tokens for the Git bridge. MCP-only tokens grant no Git access. */
export function GitTokensCard() {
  const [tokens, changeTokens, retry] = useTokens()
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<CreatedGitToken>()
  const [expanded, setExpanded] = useState(false)
  const git = tokens?.filter(token => token.uses.includes('git'))
  const active = git?.filter(token => token.projects?.length !== 0 && (!token.expiresAt || Date.parse(token.expiresAt) > Date.now())).length ?? 0

  return (
    <Card data-setting="git">
      <ServiceHeader icon={<GitLogo />} name={t('Git')} description={t('Clone, pull and push projects using a personal access token.')}
        status={git && (git.length ? t('Active tokens · {count}', { count: active }) : t('No tokens yet.'))}
        active={active > 0} retry={retry}>
        {!!git?.length && (
          <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
            {t('Manage tokens')} <ChevronDown className={expanded ? 'rotate-180' : ''} />
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={!tokens} onClick={() => setCreating(true)}>
          <Plus /> {t('Create token')}
        </Button>
      </ServiceHeader>
      {created && <CardContent><NewToken token={created} /></CardContent>}
      {expanded && !!git?.length && (
        <CardContent>
          <TokenList tokens={git} use="git" onRevoked={id => {
            changeTokens(list => list.filter(x => x.id !== id))
            if (created?.id === id) setCreated(undefined)
          }} />
        </CardContent>
      )}
      <CreateTokenDialog
        open={creating}
        onOpenChange={setCreating}
        use="git"
        onCreated={token => {
          setCreated(token)
          changeTokens(list => [token, ...list])
        }}
      />
    </Card>
  )
}
