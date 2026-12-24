// Disposable in-memory WebDAV endpoint for backup validation.
// Listens on all interfaces so the validation server container can reach it
// through host.docker.internal. Never use for production data.
import http from 'node:http'
import type { AddressInfo } from 'node:net'

export type WebDavMode = 'normal' | 'unavailable' | 'out-of-space' | 'abort-upload' | 'fail-upload'

export async function startValidationWebDav(opts: { username: string; password: string; port?: number; bindAddress?: string } = { username: 'alice', password: 'app-password' }) {
  const files = new Map<string, Buffer>()
  const folders = new Set<string>(['/'])
  const requests: string[] = []
  let mode: WebDavMode = 'normal'
  let abortNext = false
  let corruptNext = false
  const expected = `Basic ${Buffer.from(`${opts.username}:${opts.password}`).toString('base64')}`

  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    let aborted = false
    try {
      for await (const c of req) {
        chunks.push(c as Buffer)
        if (abortNext && req.method === 'PUT' && chunks.reduce((n, b) => n + b.length, 0) > 1024) {
          abortNext = false
          aborted = true
          break
        }
      }
    } catch { aborted = true }
    const body = Buffer.concat(chunks)
    const p = decodeURIComponent(new URL(req.url!, 'http://x').pathname)
    requests.push(`${req.method} ${p}`)
    if (mode === 'unavailable') return void res.writeHead(503).end('unavailable')
    if (req.headers.authorization !== expected) return void res.writeHead(401, { 'www-authenticate': 'Basic realm="dav"' }).end()
    const parent = p.replace(/\/$/, '').replace(/[^/]*$/, '')
    switch (req.method) {
      case 'PROPFIND': {
        const folder = p.endsWith('/') ? p : `${p}/`
        if (!folders.has(folder) && !files.has(p)) return void res.writeHead(404).end()
        const entry = (href: string, size?: number) =>
          `<D:response><D:href>${encodeURI(href)}</D:href><D:propstat><D:prop>${
            size === undefined ? '<D:resourcetype><D:collection/></D:resourcetype>' : `<D:resourcetype/><D:getcontentlength>${size}</D:getcontentlength>`
          }</D:prop></D:propstat></D:response>`
        let xml = files.has(p) ? entry(p, files.get(p)!.length) : entry(folder)
        if (req.headers.depth === '1' && folders.has(folder)) {
          for (const [name, data] of files) if (name.startsWith(folder) && !name.slice(folder.length).includes('/')) xml += entry(name, data.length)
          for (const f of folders) if (f !== folder && f.startsWith(folder) && !f.slice(folder.length, -1).includes('/')) xml += entry(f)
        }
        return void res.writeHead(207, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${xml}</D:multistatus>`)
      }
      case 'MKCOL': {
        const folder = p.endsWith('/') ? p : `${p}/`
        if (folders.has(folder)) return void res.writeHead(405).end()
        if (!folders.has(parent)) return void res.writeHead(409).end()
        folders.add(folder)
        return void res.writeHead(201).end()
      }
      case 'PUT':
        if (mode === 'out-of-space') return void res.writeHead(507).end('out of space')
        if (mode === 'fail-upload') return void res.writeHead(500).end('upload failed')
        if (aborted) {
          // Simulate a destination that leaves a partial object after a disconnect.
          files.set(p, body)
          res.destroy()
          return
        }
        if (!folders.has(parent)) return void res.writeHead(409).end()
        let data = body
        if (corruptNext) {
          corruptNext = false
          data = body.subarray(0, Math.max(0, Math.floor(body.length / 2)))
        }
        files.set(p, data)
        return void res.writeHead(201).end()
      case 'GET':
        return files.has(p) ? void res.writeHead(200).end(files.get(p)!) : void res.writeHead(404).end()
      case 'DELETE':
        return files.delete(p) ? void res.writeHead(204).end() : void res.writeHead(404).end()
    }
    res.writeHead(405).end()
  })
  const port = opts.port ?? 0
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, opts.bindAddress ?? '0.0.0.0', resolve)
  })
  const actualPort = (server.address() as AddressInfo).port
  return {
    port: actualPort,
    hostUrl: `http://127.0.0.1:${actualPort}`,
    containerUrl: `http://host.docker.internal:${actualPort}`,
    files,
    folders,
    requests,
    mode,
    setMode(next: WebDavMode) { mode = next },
    abortNextUpload() { abortNext = true },
    corruptNextUpload() { corruptNext = true },
    close: () => new Promise<void>(r => server.close(() => r())),
  }
}
