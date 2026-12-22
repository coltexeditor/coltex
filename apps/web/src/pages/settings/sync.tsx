import { GitTokensCard } from './git'
import { ZoteroCard } from './zotero'

/** What connects ColTex to the person's other tools: Zotero for references, git tokens for their projects. */
export function SyncSettingsPage() {
  return (
    <div className="mx-auto grid w-full max-w-3xl grid-cols-1 gap-5 sm:pt-3 sm:[&>[data-slot=card]]:[--card-spacing:1.5rem]">
      <GitTokensCard />
      <ZoteroCard />
    </div>
  )
}
