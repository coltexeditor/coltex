/** Build outside the workspace: the installed server's SDK and lockfile stay untouched. */
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { stableVersion, unpack } from '../src/ai/runtime/artifact.ts'
import { signatureInput } from '../src/ai/runtime/channel.ts'
import { RUNTIME_API } from '../src/ai/runtime/wire.ts'
import { PiProcess } from '../src/ai/runtime/process.ts'
import { includeLicenses } from './pi-licenses.ts'

const version = stableVersion.parse(process.argv[2])
const dir = path.resolve(process.argv[3]!)
const root = path.resolve(import.meta.dirname, '../../..')
const { packageManager } = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
await fs.mkdir(dir)
await fs.writeFile(path.join(dir, 'pnpm-workspace.yaml'), 'minimumReleaseAge: 1440\nminimumReleaseAgeStrict: true\n')
await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({
  name: 'coltex-pi-runtime', private: true, type: 'module', version, packageManager,
  dependencies: { '@earendil-works/pi-agent-core': version, '@earendil-works/pi-ai': version },
}))
for (const file of ['provider.ts', 'wire.ts', 'worker.ts']) {
  await fs.copyFile(path.join(import.meta.dirname, '../src/ai/runtime', file), path.join(dir, file))
}
execFileSync('pnpm', ['install', '--node-linker=hoisted', '--ignore-scripts', '--prod', ...(process.env.PI_OFFLINE ? ['--offline'] : [])], {
  cwd: dir, stdio: 'inherit',
})
if ((await fs.readFile(path.join(dir, 'pnpm-workspace.yaml'), 'utf8')).includes('minimumReleaseAgeExclude')) {
  throw new Error('Pi dependencies must pass the release age gate')
}
await includeLicenses(dir, version)
const zip = new yazl.ZipFile()
const output = pipeline(zip.outputStream, createWriteStream(`${dir}.zip`))
async function add(relative = '') {
  const entries = await fs.readdir(path.join(dir, relative), { withFileTypes: true })
  for (const entry of entries) {
    // Keep package internals such as Pi's providers/data/.manifest.json.
    if (entry.name === '.bin' || (relative === 'node_modules' && entry.name.startsWith('.'))) continue
    const name = path.join(relative, entry.name)
    if (entry.isDirectory()) await add(name)
    else if (entry.isFile()) zip.addFile(path.join(dir, name), name)
    else throw new Error(`Unexpected runtime entry: ${name}`)
  }
}
await add()
zip.end()
await output

// Test the exact archive, not the install tree. The release key is never available here.
const bytes = await fs.readFile(`${dir}.zip`)
const meta = { api: RUNTIME_API, version, platform: `${process.platform}-${process.arch}`, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') } as const
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const signature = sign(null, signatureInput(meta), privateKey).toString('base64')
const extracted = `${dir}-test`
await fs.mkdir(extracted)
await unpack(extracted, bytes, { ...meta, signature }, publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
const project = `${dir}.json`
await fs.writeFile(project, JSON.stringify({
  extends: path.join(root, 'tsconfig.base.json'), include: [path.join(extracted, '*.ts')],
  compilerOptions: { types: ['node'], typeRoots: [path.join(root, 'node_modules/@types')], paths: { '@coltex/shared': [path.join(root, 'packages/shared/src/index.ts')] } },
}))
execFileSync(path.join(root, 'node_modules/.bin/tsc'), ['-p', project], { stdio: 'inherit' })
execFileSync(process.execPath, ['--test', '--test-timeout=30000', path.join(root, 'apps/server/test/pi-process.test.ts')], {
  env: { ...process.env, PI_TEST_DIR: extracted, PI_TEST_VERSION: version }, stdio: 'inherit',
})

// Publish only public ids from the tested archive. No accounts, credentials or custom endpoints.
const runtime = await PiProcess.start({
  dir: extracted, version, providers: [], onCrash: () => { throw new Error('Pi catalog probe failed') },
  credentials: { read: async () => undefined, list: async () => [], modify: async () => undefined, delete: async () => {} },
})
try {
  const catalog = runtime.getProviders().map(p => ({ id: p.id, models: p.getModels().map(m => m.id) }))
  await fs.writeFile(`${dir}.catalog.json`, JSON.stringify(catalog))
} finally {
  runtime.stop()
}
