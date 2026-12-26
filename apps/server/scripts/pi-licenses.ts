import fs from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../../..')
const current = 'pi-earendil-MIT.txt'
const earlier = 'pi-mario-zechner-MIT.txt'

// These tags were checked against the two upstream license texts. A new
// release must match a reviewed text before it reaches the signing job.
export async function piLicense(version: string, offline: boolean, request = fetch) {
  if (/^1\.(2\.0|3\.0|4\.0|5\.[0-2]|6\.[01])$/.test(version)) return earlier
  if (/^1\.(7\.0|8\.0|9\.[01]|10\.0|11\.0|12\.0)$/.test(version)) return current
  if (offline) throw new Error('Unverified offline Pi license')
  const response = await request(`https://raw.githubusercontent.com/earendil-works/pi/v${version}/LICENSE`,
    { signal: AbortSignal.timeout(15000), redirect: 'error' })
  if (!response.ok) throw new Error('Cannot verify the Pi license')
  const license = await response.text()
  for (const file of [current, earlier]) {
    if (license.trim() === (await fs.readFile(path.join(root, 'licenses', file), 'utf8')).trim()) return file
  }
  throw new Error('Review the changed Pi license before distribution')
}

export async function includeLicenses(dir: string, version: string) {
  const license = await piLicense(version, !!process.env.PI_OFFLINE)
  for (const name of ['pi-agent-core', 'pi-ai']) {
    const pkg = JSON.parse(await fs.readFile(path.join(dir, 'node_modules/@earendil-works', name, 'package.json'), 'utf8'))
    if (pkg.name !== '@earendil-works/' + name || pkg.version !== version || pkg.license !== 'MIT') {
      throw new Error('Unexpected Pi package or license for ' + name)
    }
  }
  for (const file of ['LICENSE', 'NOTICE']) await fs.copyFile(path.join(root, file), path.join(dir, file))
  await fs.cp(path.join(root, 'licenses'), path.join(dir, 'licenses'), { recursive: true })
  await fs.writeFile(path.join(dir, 'PI-LICENSE.txt'), await fs.readFile(path.join(root, 'licenses', license)))
}
