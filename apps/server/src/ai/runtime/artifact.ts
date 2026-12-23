import { createHash, createPublicKey, verify } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fromBufferPromise } from 'yauzl'
import { z } from 'zod'
import { RUNTIME_API } from './wire.ts'

const MAX_BYTES = 64 * 1024 * 1024
const repository = 'coltexeditor/coltex-pi-runtime'
const registry = `https://ghcr.io/v2/${repository}`
const platform = `${process.platform}-${process.arch}`
export const stableVersion = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/)
export const signedRelease = z.strictObject({
  version: stableVersion,
  api: z.literal(RUNTIME_API),
  platform: z.literal(platform),
  bytes: z.number().int().positive().max(MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  signature: z.string().length(88),
})
export type Release = z.infer<typeof signedRelease>
export type Source = {
  latest: () => Promise<Release>
  download: (release: Release) => Promise<Buffer>
  upstream: () => Promise<string>
}

export function newer(version: string, current: string) {
  const a = stableVersion.parse(version).split('.').map(Number)
  const b = stableVersion.parse(current).split('.').map(Number)
  return (a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!) > 0
}

/** Sign the protocol, platform and immutable bytes together. A registry tag is never a trust root. */
export function signatureInput(r: Omit<Release, 'signature'>) {
  return Buffer.from(['coltex-pi', r.api, r.platform, r.version, r.bytes, r.sha256].join('\n'))
}

export function checkRelease(input: unknown, publicKey: string): Release {
  const release = signedRelease.parse(input)
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' })
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, signatureInput(release), key, Buffer.from(release.signature, 'base64'))) {
    throw new Error('Invalid Pi runtime signature')
  }
  return release
}

/** Always extract a fresh verified copy, including on restart and rollback. No links or executable install scripts. */
export async function unpack(dir: string, bytes: Buffer, release: Release, publicKey: string) {
  checkRelease(release, publicKey)
  if (bytes.length !== release.bytes || createHash('sha256').update(bytes).digest('hex') !== release.sha256) {
    throw new Error('Damaged Pi runtime package')
  }
  const zip = await fromBufferPromise(bytes, { lazyEntries: true, strictFileNames: true })
  let total = 0
  try {
    if (zip.entryCount > 40_000) throw new Error('Too many Pi runtime files')
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName
      if (name.split('/').some(p => !p || p === '.' || p === '..') || name.includes('\\') || path.isAbsolute(name)) {
        throw new Error('Invalid Pi runtime path')
      }
      total += entry.uncompressedSize
      if (total > 384 * 1024 * 1024) throw new Error('Pi runtime is too large')
      const file = path.join(dir, name)
      await fs.mkdir(path.dirname(file), { recursive: true })
      await pipeline(await zip.openReadStreamPromise(entry), createWriteStream(file, { flags: 'wx', mode: 0o600 }))
    }
  } finally {
    zip.close()
  }
}

async function get(url: string, limit: number, headers?: Record<string, string>) {
  const signal = AbortSignal.timeout(120_000)
  let response = await fetch(url, { headers, signal, redirect: 'manual' })
  // GHCR serves large blobs from a signed CDN URL. Never forward the bearer token.
  if (response.status === 307 && url.startsWith(`${registry}/blobs/`)) {
    const location = new URL(response.headers.get('location') ?? '')
    if (location.origin !== 'https://pkg-containers.githubusercontent.com') throw new Error('Unexpected Pi registry redirect')
    response = await fetch(location, { redirect: 'error', signal })
  }
  if (!response.ok || !response.body) throw new Error(`Pi update request failed (HTTP ${response.status})`)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > limit) throw new Error('Pi update response exceeds its size limit')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

async function auth() {
  const data = await get(`https://ghcr.io/token?service=ghcr.io&scope=repository:${repository}:pull`, 16384)
  const { token } = z.object({ token: z.string().min(1) }).parse(JSON.parse(data.toString()))
  return { authorization: `Bearer ${token}` }
}

export const registrySource: Source = {
  async latest() {
    const data = await get(`${registry}/manifests/v${RUNTIME_API}-${platform}`, 32768, {
      ...await auth(), accept: 'application/vnd.oci.image.manifest.v1+json',
    })
    const manifest = JSON.parse(data.toString())
    return signedRelease.parse(JSON.parse(manifest.annotations['org.coltex.pi.release']))
  },
  async download(release) {
    return get(`${registry}/blobs/sha256:${release.sha256}`, release.bytes, await auth())
  },
  async upstream() {
    const versions = await Promise.all(['pi-ai', 'pi-agent-core'].map(async name => {
      const data = await get(`https://registry.npmjs.org/@earendil-works%2f${name}/latest`, 512 * 1024)
      return stableVersion.parse(JSON.parse(data.toString()).version)
    }))
    if (versions[0] !== versions[1]) throw new Error('Pi package versions do not match yet. Try again later.')
    return versions[0]!
  },
}
