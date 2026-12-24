// Real loopback TLS termination in front of the API, with an isolated test database.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

process.env.TEST_DB ??= 'coltex_https_test'
const { createTestApp } = await import('../../test/helpers.ts')
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'coltex-test-tls-'))
let app: Awaited<ReturnType<typeof createTestApp>> | undefined
let proxy: https.Server | undefined
try {
  await fs.writeFile(path.join(dir, 'test.cnf'), [
    '[req]', 'distinguished_name=dn', 'x509_extensions=extensions', 'prompt=no',
    '[dn]', 'CN=127.0.0.1', '[extensions]', 'subjectAltName=IP:127.0.0.1',
  ].join('\n'))
  await promisify(execFile)('openssl', ['req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-config', 'test.cnf', '-days', '1', '-keyout', 'key.pem', '-out', 'cert.pem'], { cwd: dir })
  const cert = await fs.readFile(path.join(dir, 'cert.pem'))
  let upstream = ''
  proxy = https.createServer({ cert, key: await fs.readFile(path.join(dir, 'key.pem')) }, (req, res) => {
    const forward = http.request(upstream + req.url, {
      method: req.method, headers: { ...req.headers, 'x-forwarded-proto': 'https' },
    }, reply => {
      res.writeHead(reply.statusCode!, reply.headers)
      reply.pipe(res)
    })
    forward.on('error', () => res.writeHead(502).end())
    req.pipe(forward)
  })
  await new Promise<void>(resolve => proxy!.listen(0, '127.0.0.1', resolve))
  const publicUrl = 'https://127.0.0.1:' + (proxy.address() as AddressInfo).port
  app = await createTestApp({ publicUrl })
  upstream = await app.app.listen({ host: '127.0.0.1', port: 0 })
  const request = (route: string, payload?: object, cookie = '', origin = publicUrl) =>
    new Promise<http.IncomingMessage>((resolve, reject) => {
      https.request(publicUrl + '/api/' + route, {
        ca: cert, agent: false, method: payload ? 'POST' : 'GET',
        headers: { origin, cookie, ...(payload ? { 'content-type': 'application/json' } : {}) },
        signal: AbortSignal.timeout(10000),
      }, reply => {
        reply.on('end', () => resolve(reply))
        reply.resume()
      }).on('error', reject).end(payload && JSON.stringify(payload))
    })
  const login = { email: 'tls@validation.test', password: 'Synthetic-test-85' }
  const setup = await request('setup', { name: 'TLS', ...login })
  assert.ok(setup.statusCode! < 300)
  const badOrigin = await request('auth/sign-in/email', login, '', 'https://other.invalid')
  assert.equal(badOrigin.statusCode, 403)
  const result = await request('auth/sign-in/email', login)
  assert.equal(result.statusCode, 200)
  const cookies = result.headers['set-cookie'] ?? []
  assert.ok(cookies.length > 0 && cookies.every(c =>
    /;\s*secure\b/i.test(c) && /;\s*httponly\b/i.test(c) && /;\s*samesite=lax\b/i.test(c) && /;\s*path=\/(;|$)/i.test(c)))
  const cookie = cookies.map(c => c.split(';')[0]).join('; ')
  assert.equal((await request('projects', undefined, cookie)).statusCode, 200)
  assert.equal((await request('auth/sign-out', {}, cookie)).statusCode, 200)
  assert.equal((await request('projects', undefined, cookie)).statusCode, 401)
  console.log('PASS TLS origin, Secure, HttpOnly, SameSite, authenticated request and revocation')
} finally {
  proxy?.close()
  await app?.close()
  await fs.rm(dir, { recursive: true, force: true })
}
