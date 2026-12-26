/** Release job only. Use Node built-ins, never install or import the candidate in this job. */
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { indexInput, readIndex, signatureInput } from '../src/ai/runtime/channel.ts'
import { RUNTIME_API } from '../src/ai/runtime/wire.ts'

const key = createPrivateKey({ key: Buffer.from(process.env.PI_PRIVATE_KEY!, 'base64'), format: 'der', type: 'pkcs8' })
const publicKey = process.env.PI_PUBLIC_KEY!
if (key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') !== publicKey) {
  throw new Error('Pi signing key does not match the server trust anchor')
}
const versions = process.argv.slice(2)
if (!versions.length || versions.some(v => !/^\d+\.\d+\.\d+$/.test(v))) throw new Error('Expected stable Pi versions')
const hash = (content: Buffer | string) => createHash('sha256').update(content).digest('hex')
const signature = (payload: Buffer) => sign(null, payload, key).toString('base64')

for (const platform of ['linux-x64', 'linux-arm64']) {
  const prior = JSON.parse(await readFile(`prior-${platform}.json`, 'utf8'))
  const previous = readIndex(prior, platform, publicKey)
  const entries = previous.filter(r => !versions.includes(r.version))
  // Sign the latest last so its manifest can carry the complete verified index.
  for (const version of versions.toReversed()) {
    const name = platform + '-' + version
    const data = await readFile(name + '.zip')
    const catalog = await readFile(name + '.catalog.json')
    if (!data.length || data.length > 64 * 1024 * 1024) throw new Error('Invalid runtime size')
    if (!catalog.length || catalog.length > 2 * 1024 * 1024) throw new Error('Invalid catalog size')
    const release = { api: RUNTIME_API, platform, version, bytes: data.length, sha256: hash(data) }
    const entry = { ...release, catalog: hash(catalog) }
    entries.unshift({ ...entry, signature: signature(signatureInput(entry)) })
    const annotations: Record<string, string> = {
      'org.opencontainers.image.source': 'https://github.com/coltexeditor/coltex',
      'org.opencontainers.image.version': version,
      // Preserve the original v1 signature for servers that only understand the latest release.
      'org.coltex.pi.release': JSON.stringify({ ...release, signature: signature(signatureInput(release)) }),
    }
    if (version === versions[0]) {
      const index = JSON.stringify(entries)
      annotations['org.coltex.pi.versions'] = index
      annotations['org.coltex.pi.signature'] = signature(indexInput(platform, index))
    }
    const manifest = JSON.stringify({
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config: { mediaType: 'application/vnd.oci.empty.v1+json', size: 2, digest: `sha256:${hash('{}')}` },
      layers: [
        { mediaType: 'application/vnd.coltex.pi.v1+zip', size: data.length, digest: 'sha256:' + release.sha256 },
        { mediaType: 'application/vnd.coltex.pi.catalog.v1+json', size: catalog.length, digest: 'sha256:' + entry.catalog },
      ],
      annotations,
    })
    if (entries.length > 512 || Buffer.byteLength(manifest) > 256 * 1024) throw new Error('Pi index exceeds server limits')
    await writeFile(name + '.json', manifest)
  }
}
