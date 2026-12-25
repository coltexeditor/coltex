import { createHash } from 'node:crypto'

// A new tab has no application bundle yet. Keep checking through container
// replacement, including temporary proxy errors, and preserve its hash route.
const poll = `async function check() {
  try {
    const res = await fetch('/api/maintenance', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (res.ok && (await res.json()).phase === 'ready') {
      location.reload()
      return
    }
  } catch {}
  setTimeout(check, 3000)
}
setTimeout(check, 3000)`
const digest = createHash('sha256').update(poll).digest('base64')
export const maintenancePolicy = "default-src 'none'; script-src 'sha256-" + digest +
  "'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

export function maintenancePage(language: string) {
  const zh = /^zh\b/i.test(language)
  const title = zh ? '系统正在升级' : 'System upgrade in progress'
  const message = zh ? '升级完成后，此页面会自动重新加载。' : 'This page will reload automatically when the upgrade is complete.'
  return `<!doctype html>
<html lang="${zh ? 'zh' : 'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ColTex</title>
<noscript><meta http-equiv="refresh" content="10"></noscript>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.65 system-ui,sans-serif;background:#eef3fb;color:#182338}
main{box-sizing:border-box;width:min(368px,92vw);text-align:center;padding:30px;border:1px solid #94a3b830;border-radius:18px;background:#fff;box-shadow:0 16px 56px #1e3a6014}
svg{width:76px;color:#2563eb}h1{font-size:21px;line-height:1.35;margin:12px 0 8px}p{margin:0;opacity:.78}
div{height:4px;background:#94a3b830;overflow:hidden;border-radius:4px;margin-top:24px}
div:after{content:"";display:block;width:40%;height:100%;border-radius:4px;background:#3676ed;animation:wait 1.6s ease-in-out infinite alternate}
@keyframes wait{to{transform:translateX(150%)}}
@media(prefers-reduced-motion:reduce){div:after{animation:none;width:100%}}
@media(prefers-color-scheme:dark){body{background:#101725;color:#e7eefb}main{background:#1a2639}svg{color:#83afff}}
</style></head>
<body><main>
<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<path d="M23 7h23l15 15v40a7 7 0 0 1-7 7H23a7 7 0 0 1-7-7V14a7 7 0 0 1 7-7Z" fill="currentColor" fill-opacity=".09"/>
<path d="M46 8v10a5 5 0 0 0 5 5h9M27 31h21M27 40h16M27 49h9"/>
<circle cx="57" cy="57" r="17" fill="#2563eb" stroke="none"/><path d="M57 64V50m-6 6 6-6 6 6" stroke="white"/>
</svg>
<h1>${title}</h1><p role="status">${message}</p><div aria-hidden="true"></div>
</main><script>${poll}</script></body></html>`
}
