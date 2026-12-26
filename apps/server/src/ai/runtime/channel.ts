// Also used by the isolated signing job. Keep this module free of third-party imports.
import { createPublicKey, verify } from 'node:crypto'
import { RUNTIME_API } from './wire.ts'

type Payload = { api: number; platform: string; version: string; bytes: number; sha256: string; catalog?: string }

type Entry = Payload & { catalog: string; signature: string }

export function signatureInput(r: Payload) {
  const fields = ['coltex-pi', r.api, r.platform, r.version, r.bytes, r.sha256]
  if (r.catalog) fields.push(r.catalog)
  return Buffer.from(fields.join('\n'))
}

export function indexInput(platform: string, versions: string) {
  return Buffer.from(['coltex-pi-index', RUNTIME_API, platform, versions].join('\n'))
}

export function verifySignature(payload: Buffer, signature: string, publicKey: string) {
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' })
  if (key.asymmetricKeyType !== 'ed25519' || !verify(null, payload, key, Buffer.from(signature, 'base64'))) {
    throw new Error('Invalid Pi runtime signature')
  }
}

// Verify before parsing or carrying entries forward into the next publication.
export function readIndex(annotations: Record<string, string>, platform: string, publicKey: string): Entry[] {
  const versions = annotations['org.coltex.pi.versions']
  const signature = annotations['org.coltex.pi.signature']
  if (versions === undefined && signature === undefined) return []
  if (!versions || !signature) throw new Error('Incomplete Pi runtime index')
  verifySignature(indexInput(platform, versions), signature, publicKey)
  return JSON.parse(versions)
}
