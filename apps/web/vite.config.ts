import fs from 'node:fs'
import path from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const require = createRequire(import.meta.url)
const pdfjsDir = path.dirname(require.resolve('pdfjs-dist/package.json'))
/** pdf.js runtime assets: CMaps (CJK text), standard fonts, wasm decoders, ICC profiles. */
const PDFJS_ASSETS = ['cmaps', 'standard_fonts', 'wasm', 'iccs']

/** Serve pdf.js assets at /pdfjs/* in dev and copy them into the build output. */
function pdfjsAssets(): Plugin {
  let outDir = 'dist'
  return {
    name: 'coltex-pdfjs-assets',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\/+/, '')
        const file = path.join(pdfjsDir, rel)
        const top = rel.split('/')[0]!
        if (!PDFJS_ASSETS.includes(top) || !file.startsWith(pdfjsDir) || !fs.existsSync(file)) return next()
        fs.createReadStream(file).pipe(res)
      })
    },
    writeBundle() {
      fs.mkdirSync(path.join(outDir, 'pdfjs'), { recursive: true })
      fs.copyFileSync(path.join(pdfjsDir, 'LICENSE'), path.join(outDir, 'pdfjs/LICENSE.txt'))
      for (const dir of PDFJS_ASSETS) {
        fs.cpSync(path.join(pdfjsDir, dir), path.join(outDir, 'pdfjs', dir), { recursive: true })
      }
    },
  }
}

/** Fetched by scripts/dictionaries.ts (run before `dev` and `build`). */
const dictionariesDir = path.resolve(import.meta.dirname, 'vendor/dictionaries')
/** Hunspell dictionaries (.aff/.dic) and their licences; nothing else from the package is served. */
const DICTIONARY_FILE = /^[A-Za-z_]+\.(aff|dic)$|^[a-z-]+\.copyright\.txt$/

/**
 * Serve the spell-check dictionaries at /dictionaries/* in dev and copy them
 * into the build output. The browser downloads only the project's language.
 */
function dictionaries(): Plugin {
  let outDir = 'dist'
  return {
    name: 'coltex-dictionaries',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/dictionaries', (req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\/+/, '')
        const file = path.join(dictionariesDir, name)
        if (!DICTIONARY_FILE.test(name) || !fs.existsSync(file)) return next()
        res.setHeader('content-type', name.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream')
        fs.createReadStream(file).pipe(res)
      })
    },
    writeBundle() {
      const target = path.join(outDir, 'dictionaries')
      fs.mkdirSync(target, { recursive: true })
      for (const name of fs.readdirSync(dictionariesDir)) {
        if (DICTIONARY_FILE.test(name)) fs.copyFileSync(path.join(dictionariesDir, name), path.join(target, name))
      }
    },
  }
}

// On a relayed tailnet connection the first visit can be bandwidth-bound.
// Prepare both encodings once, without spending CPU on each request.
function compressedAssets(): Plugin {
  return {
    name: 'coltex-compressed-assets',
    apply: 'build',
    writeBundle({ dir }, bundle) {
      if (!dir) return
      for (const name of Object.keys(bundle)) {
        if (!/^assets\/.*\.(js|css|mjs|wasm)$/.test(name)) continue
        const file = path.join(dir, name)
        const data = fs.readFileSync(file)
        if (data.length < 1024) continue
        fs.writeFileSync(file + '.br', brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }))
        fs.writeFileSync(file + '.gz', gzipSync(data))
      }
    },
  }
}

function distributionNotices(): Plugin {
  return {
    name: 'coltex-distribution-notices',
    apply: 'build',
    generateBundle: { order: 'post', handler(_, bundle) {
      const root = path.resolve(import.meta.dirname, '../..')
      for (const file of ['LICENSE', 'NOTICE']) {
        this.emitFile({ type: 'asset', fileName: file + '.txt', source: fs.readFileSync(path.join(root, file)) })
      }
      for (const file of fs.readdirSync(path.join(root, 'licenses'))) {
        this.emitFile({ type: 'asset', fileName: 'licenses/' + file, source: fs.readFileSync(path.join(root, 'licenses', file)) })
      }
      const metadata = bundle['licenses.json']
      if (metadata?.type !== 'asset') throw new Error('Missing dependency licenses')
      const entries: { name: string; version: string; identifier?: string; text?: string }[] =
        JSON.parse(Buffer.from(metadata.source).toString())
      const fallback: Record<string, string> = {
        '@lobehub/icons-static-svg@1.107.0': 'lobe-icons-MIT.txt',
        'react-remove-scroll-bar@2.3.8': 'react-remove-scroll-bar-MIT.txt',
        'remark-math@6.0.0': 'remark-math-MIT.txt',
      }
      const notices = entries.map(({ name, version, identifier, text }) => {
        const file = fallback[name + '@' + version]
        if (!text && file && identifier === 'MIT') text = fs.readFileSync(path.join(root, 'licenses', file), 'utf8')
        if (!text) throw new Error('Missing license text for ' + name + '@' + version)
        return '## ' + name + ' - ' + version + (identifier ? ' (' + identifier + ')' : '') + '\n\n' + text.trim()
      })
      delete bundle['licenses.json']
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: notices.join('\n\n') + '\n' })
    } },
  }
}

export default defineConfig({
  build: { license: { fileName: 'licenses.json' } },
  plugins: [react(), tailwindcss(), pdfjsAssets(), dictionaries(), distributionNotices(), compressedAssets()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    port: 5173,
    proxy: {
      // `ws` so the real-time collaboration WebSocket (/api/collab) is proxied too.
      '/api': { target: 'http://localhost:3000', ws: true },
    },
  },
})
