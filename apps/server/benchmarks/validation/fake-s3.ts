// Disposable in-memory S3-compatible endpoint for validation (path-style, no
// signature validation). Listens on all interfaces for the validation server
// container via host.docker.internal. Never use for production data.
import crypto from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export async function startValidationS3(bucket = 'coltex', port = 0, bindAddress = '0.0.0.0') {
  const objects = new Map<string, Buffer>()
  const etag = (b: Buffer) => `"${crypto.createHash('md5').update(b).digest('hex')}"`
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let unavailable = false
  let failPut = false
  const requests: string[] = []

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url!, 'http://x')
    const [, b, ...rest] = url.pathname.split('/')
    requests.push(`${req.method} ${url.pathname}`)
    if (unavailable) return void res.writeHead(503).end('<Error><Code>ServiceUnavailable</Code></Error>')
    if (b !== bucket) return void res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>')
    const key = rest.map(decodeURIComponent).join('/')

    if (!key && req.method === 'GET') {
      const prefix = url.searchParams.get('prefix') ?? ''
      const max = Number(url.searchParams.get('max-keys') ?? 1000)
      const after = url.searchParams.get('continuation-token') ?? ''
      const keys = [...objects.keys()].filter(k => k.startsWith(prefix) && k > after).sort()
      const page = keys.slice(0, Math.min(max, 1000))
      const truncated = keys.length > page.length
      res.writeHead(200, { 'content-type': 'application/xml' }).end(
        `<ListBucketResult>${page
          .map(k => `<Contents><Key>${xml(encodeURIComponent(k).replace(/%2F/g, '/'))}</Key><Size>${objects.get(k)!.length}</Size><ETag>${xml(etag(objects.get(k)!))}</ETag><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents>`)
          .join('')}<IsTruncated>${truncated}</IsTruncated>${truncated ? `<NextContinuationToken>${xml(page.at(-1)!)}</NextContinuationToken>` : ''}</ListBucketResult>`,
      )
      return
    }
    if (!key && req.method === 'POST' && url.searchParams.has('delete')) {
      for (const m of body.toString().matchAll(/<Key>([\s\S]*?)<\/Key>/g)) {
        objects.delete(m[1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'))
      }
      return void res.writeHead(200).end('<DeleteResult></DeleteResult>')
    }
    const found = objects.get(key)
    switch (req.method) {
      case 'GET':
      case 'HEAD':
        if (!found) return void res.writeHead(404).end(req.method === 'GET' ? '<Error><Code>NoSuchKey</Code></Error>' : undefined)
        return void res.writeHead(200, { 'content-length': found.length, etag: etag(found) }).end(req.method === 'GET' ? found : undefined)
      case 'PUT': {
        if (failPut) return void res.writeHead(500).end('<Error><Code>InternalError</Code></Error>')
        const source = req.headers['x-amz-copy-source']
        if (typeof source === 'string') {
          const from = source.split('/').slice(2).map(decodeURIComponent).join('/')
          const data = objects.get(from)
          if (!data) return void res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>')
          objects.set(key, data)
          return void res.writeHead(200).end('<CopyObjectResult></CopyObjectResult>')
        }
        objects.set(key, body)
        return void res.writeHead(200, { etag: etag(body) }).end()
      }
      case 'DELETE':
        objects.delete(key)
        return void res.writeHead(204).end()
    }
    res.writeHead(405).end()
  })
  await new Promise<void>(r => server.listen(port, bindAddress, r))
  const actualPort = (server.address() as AddressInfo).port
  return {
    port: actualPort,
    hostUrl: `http://127.0.0.1:${actualPort}`,
    containerUrl: `http://host.docker.internal:${actualPort}`,
    bucket,
    objects,
    requests,
    setUnavailable(next: boolean) { unavailable = next },
    setFailPut(next: boolean) { failPut = next },
    close: () => new Promise<void>(r => server.close(() => r())),
  }
}
