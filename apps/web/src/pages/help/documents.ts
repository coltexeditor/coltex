// Vite splits the Markdown by language and chapter. Reading one article should
// not fetch the rest of the manual unless the reader opens search.
const docs = import.meta.glob<string>('./docs/*/*.md', { query: '?raw', import: 'default' })

export function loadDoc(locale: string, id: string) {
  const load = docs[`./docs/${locale}/${id}.md`] ?? docs[`./docs/en/${id}.md`]
  return load!()
}
