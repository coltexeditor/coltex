// Compose interpolates each file before applying overrides. Supply the two
// production inputs here for older development checkouts without either one.
// Keep the localhost Valkey passwordless when the host app has no password.
import { spawnSync } from 'node:child_process'

const env = { ...process.env }
env.POSTGRES_PASSWORD ||= 'coltex'
env.COLTEX_DEV_VALKEY = env.VALKEY_PASSWORD || ''
env.VALKEY_PASSWORD ||= 'unused-in-development'
const result = spawnSync('docker', [
  'compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.dev.yml', ...process.argv.slice(2),
], { stdio: 'inherit', env })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
