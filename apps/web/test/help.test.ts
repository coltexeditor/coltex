import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { LOCALE_LABELS } from '../src/lib/locales.ts'
import { indexChapter, outline, searchHelp, sectionAnchors } from '../src/pages/help/outline.ts'

const root = new URL('../src/pages/help/docs/', import.meta.url)
const read = (locale: string, id: string) => readFileSync(new URL(`${locale}/${id}.md`, root), 'utf8')

test('all help languages have the same named sections and valid internal links', () => {
  const files = readdirSync(new URL('en/', root)).filter(name => name.endsWith('.md')).sort()
  for (const locale of Object.keys(LOCALE_LABELS)) {
    assert.deepEqual(readdirSync(new URL(locale + '/', root)).filter(name => name.endsWith('.md')).sort(), files)
    for (const name of files) {
      const id = name.slice(0, -3)
      const markdown = read(locale, id)
      const anchors = outline(id, markdown).map(h => h.anchor)
      assert.deepEqual(anchors, sectionAnchors[id], locale + '/' + name)
      assert.equal(new Set(anchors).size, anchors.length)
      for (const [, target, section] of markdown.matchAll(/\]\(#\/help\/([\w-]+)(?:\?section=([\w-]+))?\)/g)) {
        assert.ok(files.includes(target + '.md'), target)
        if (section) assert.ok(sectionAnchors[target!]?.includes(section), section)
      }
    }
  }
})

test('help search ranks headings, searches the body and requires all query terms', () => {
  const index = ['projects', 'references', 'settings'].flatMap(id => indexChapter(id, id, read('en', id)))
  assert.equal(searchHelp(index, 'zOTero')[0]?.href, '#/help/references?section=zotero')
  assert.equal(searchHelp(index, 'overleaf   latexmkrc')[0]?.href, '#/help/projects?section=import')
  assert.deepEqual(searchHelp(index, 'Zotero latexmkrc'), [])
  const zh = indexChapter('getting-started', '快速上手', read('zh-CN', 'getting-started'))
  assert.equal(searchHelp(zh, '可审阅')[0]?.href, '#/help/getting-started?section=share')
})

test('the copyable LaTeX example matches the blank project in every language', () => {
  const source = readFileSync(new URL('../../server/templates/article/main.tex', import.meta.url), 'utf8')
  assert.ok(source.includes('Hello, ColTex!'))
  for (const locale of Object.keys(LOCALE_LABELS)) {
    const doc = read(locale, 'getting-started')
    assert.ok(doc.includes('Hello, ColTex!'))
    assert.equal(doc.match(/```latex\n([\s\S]+?)\n```/)?.[1], '\\[\n  f(x) = (x-2)^2 + 1\n\\]')
  }
})
