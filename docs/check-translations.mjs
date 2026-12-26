// Run from the repository root with Node.js. No services or third-party packages needed.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const dirs = path => readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()
const locales = dirs('apps/web/src/pages/help/docs').filter(lang => lang !== 'en')
const files = root => ['guides', 'operations'].flatMap(group =>
  readdirSync(join(root, group)).filter(name => name.endsWith('.md')).map(name => group + '/' + name)).sort()
const originals = files('docs')
const stamp = /^<!-- source-sha256: ([0-9a-f]{64}) -->$/m
const digest = text => createHash('sha256').update(text).digest('hex')
const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s/g, '-')
const headings = text => [...text.matchAll(/^(#{1,4}) (.+)$/gm)].map(m => slug(m[2]))
const errors = []
function compare(path, what, expected, actual) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    errors.push(`${path}: ${what} should be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

// Normalise hard-wrapped paragraphs, keeping list items and table cells distinct.
// Commands may change position within a sentence, but not cross a row or step.
function blocks(md) {
  const out = []
  let code = false
  for (const line of md.replace(stamp, '').split('\n')) {
    if (line.trimStart().startsWith('```')) {
      code = !code
      out.push(['fence', line])
    } else if (code) out.push(['code', line])
    else if (!line.trim()) out.push(['', ''])
    else if (line.startsWith('|')) {
      const cells = line.slice(1, -1).split(/(?<!\\)\|/)
      cells.forEach((s, i) => out.push(['cell ' + i, s.trim()]))
    } else {
      const prefix = line.match(/^(#{1,4}|[*-]|\d+\.) /)?.[1]
      const last = out.at(-1)
      if (!prefix && last?.[0]) last[1] += ' ' + line.trim()
      else out.push([prefix ?? 'paragraph', line.trim()])
    }
  }
  return out.filter(([type]) => type)
}

// Compare local links by destination and heading position. GitHub fragments
// follow each language's heading text, unlike the stable IDs on the website.
function links(path, text, lang) {
  return [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map(([, href]) => {
    if (/^https?:/.test(href)) return href
    const [file, hash] = href.split('#')
    const target = resolve(dirname(path), file)
    if (!existsSync(target)) {
      errors.push(`${path}: broken link ${href}`)
      return href
    }
    let name = relative(process.cwd(), target).replaceAll('\\', '/')
    if (lang) name = name.replace(`docs/i18n/${lang}/`, 'docs/').replace(`readmes/${lang}.md`, 'README.md')
    if (!hash) return name
    const md = read(target)
    if (md.includes(`id="${hash}"`)) return name + '#' + hash
    const targetHeading = headings(md).indexOf(decodeURIComponent(hash))
    if (targetHeading < 0) errors.push(`${path}: missing anchor ${href}`)
    return name + '#' + targetHeading
  }).sort()
}

const literals = s => [...s.matchAll(/`([^`]+)`/g)].map(m => m[1]).sort()
const numbers = s => s.replace(/`[^`]+`|\]\([^)]+\)/g, '').match(/\d+(?:\.\d+)*/g) ?? []
const labels = s => [...s.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1])

function check(path, sourcePath, lang, ui) {
  const src = read(sourcePath)
  const md = read(path)
  if (md.match(stamp)?.[1] !== digest(src)) {
    errors.push(`${path}: review changes to ${sourcePath} before updating the source-sha256 marker to ${digest(src)}`)
  }
  if (/\{\d+\}|\uFFFD/.test(md)) errors.push(`${path}: unresolved placeholder or encoding error`)
  const original = blocks(src)
  const translated = blocks(md)
  if (original.length !== translated.length) {
    errors.push(`${path}: expected ${original.length} blocks, got ${translated.length}`)
    return
  }
  original.forEach(([type, s], i) => {
    const [kind, t] = translated[i]
    const at = path + ' block ' + (i + 1)
    compare(at, 'block type', type, kind)
    if (type === 'code' || type === 'fence') {
      compare(at, 'literal code', s, t)
      return
    }
    compare(at, 'inline code', literals(s), literals(t))
    compare(at, 'links', links(sourcePath, s), links(path, t, lang))
    const required = labels(s).map(label => label.split(' → ')).filter(parts => parts.every(x => ui[x]))
    for (const parts of required) {
      const local = parts.map(x => ui[x]).join(' → ')
      if (!labels(t).includes(local)) errors.push(`${at}: missing localized UI label ${local}`)
    }
    // Languages can express English number words as digits.
    const actual = numbers(t)
    for (const n of numbers(s)) {
      const j = actual.indexOf(n)
      if (j < 0) errors.push(`${at}: missing number ${n}`)
      else actual.splice(j, 1)
    }
    if (s === t && /[a-zA-Z]+(?: [a-zA-Z]+){5}/.test(s.replace(/`[^`]+`/g, ''))) {
      errors.push(`${at}: possible untranslated text`)
    }
  })
}

compare('docs/i18n', 'locales', locales, dirs('docs/i18n'))
for (const lang of locales) {
  const root = 'docs/i18n/' + lang
  if (!existsSync(root)) continue
  const { default: ui } = await import(`../apps/web/src/locales/${lang}/index.ts`)
  compare(root, 'documents', originals, files(root))
  const index = root + '/README.md'
  const destinations = links(index, read(index), lang)
  const readme = read('readmes/' + lang + '.md')
  for (const name of ['README.md', 'guides/writing.md', 'guides/teams.md', 'guides/maintenance.md', 'operations/pi-runtime.md']) {
    if (!readme.includes(`](../${root}/${name})`)) errors.push(`readmes/${lang}.md: missing localized link to ${name}`)
  }
  if (!read('docs/README.md').includes(`](./i18n/${lang}/README.md)`)) errors.push(`docs/README.md: missing ${lang}`)
  for (const file of originals) {
    if (!destinations.includes('docs/' + file)) errors.push(`${index}: missing ${file}`)
    if (existsSync(root + '/' + file)) check(root + '/' + file, 'docs/' + file, lang, ui)
  }
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else console.log(`Checked ${originals.length} guides and operations documents in ${locales.length + 1} languages.`)
