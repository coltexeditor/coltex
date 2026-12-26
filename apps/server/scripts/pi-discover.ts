/** Select the weekly candidate and bootstrap the requested downloads on both platforms. */
import fs from 'node:fs'
import path from 'node:path'
import { readIndex } from '../src/ai/runtime/channel.ts'

const output = (name: string, value: string) => fs.appendFileSync(process.env.GITHUB_OUTPUT!, name + '=' + value + '\n')
const registry = async (name: string) => {
  const response = await fetch('https://registry.npmjs.org/@earendil-works%2f' + name)
  if (!response.ok) throw Error('npm: ' + response.status)
  return await response.json() as { 'dist-tags': { latest: string }; time: Record<string, string> }
}

async function discover() {
  const [ai, agent] = await Promise.all(['pi-ai', 'pi-agent-core'].map(registry))
  const version = ai['dist-tags'].latest
  const stable = /^\d+\.\d+\.\d+$/
  if (!stable.test(version) || agent['dist-tags'].latest !== version) return 'unpaired'
  output('version', version)
  // The server supplies its bundled version locally, even without a channel.
  const downloads: string[] = JSON.parse(fs.readFileSync(new URL('./pi-versions.json', import.meta.url), 'utf8'))
  const required = [...new Set([version, ...downloads])]
  const newer = (v: string) => v.localeCompare(version, 'en', { numeric: true }) > 0
  if (required.some(v => !stable.test(v) || newer(v))) throw Error('Invalid Pi release order')
  if (!required.every(v => [ai, agent].every(pkg => Date.parse(pkg.time[v]) < Date.now() - 86400000))) return 'waiting'

  const repo = 'coltexeditor/coltex-pi-runtime'
  const credentials = Buffer.from(process.env.GITHUB_ACTOR + ':' + process.env.GH_TOKEN).toString('base64')
  const auth = await fetch(`https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull`,
    { headers: { authorization: 'Basic ' + credentials } })
  if (!auth.ok) throw Error('GHCR authentication: ' + auth.status)
  const { token } = await auth.json() as { token: string }
  const channels = await Promise.all(['linux-x64', 'linux-arm64'].map(async platform => {
    const response = await fetch(`https://ghcr.io/v2/${repo}/manifests/v1-${platform}`, {
      headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.oci.image.manifest.v1+json' },
    })
    if (!response.ok && response.status !== 404) throw Error('GHCR: ' + response.status)
    const annotations = response.ok ? (await response.json() as { annotations: Record<string, string> }).annotations : {}
    const entries = readIndex(annotations, platform, process.env.PI_PUBLIC_KEY!)
    if (entries.some(r => newer(r.version))) throw Error('Refusing to downgrade the Pi channel')
    fs.writeFileSync(path.join(process.env.RUNNER_TEMP!, 'prior-' + platform + '.json'), JSON.stringify(annotations))
    return entries.map(r => r.version)
  }))
  const missing = required.filter(v => !channels.every(c => c.includes(v)))
  if (process.env.SKIP_CURRENT === 'true' && !missing.length && channels.every(c => c[0] === version)) return 'current'
  output('versions', [...new Set([version, ...missing])].join(' '))
  return 'candidate'
}

output('decision', await discover())
