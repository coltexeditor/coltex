// Invoked via docker exec inside the running server container.
import http from 'node:http'
const action = process.argv[2]
if (!action || !['announce', 'freeze', 'refreeze', 'cancel'].includes(action)) throw new Error('Invalid maintenance request')
const req = http.request({ socketPath: '/tmp/coltex-maintenance.sock', path: '/' + action, method: 'POST' }, res => {
  res.resume()
  if (res.statusCode !== 204) {
    console.error('Upgrade paused. Check pending saves and busy tasks before retrying.')
    process.exitCode = 1
  }
})
// Keep the original drain and persistence budget after the 30-second warning.
req.setTimeout(action === 'freeze' ? 120000 : 90000, () => req.destroy(new Error('Maintenance request timed out')))
req.end()
