type Query =
  | { mode: 'commands'; search: string }
  | { mode: 'files'; search: string; line?: number }

/** Interpret a trailing line number only for text files. Literal paths take
 * precedence, e.g. a project file named "notes:2". */
export function quickOpenQuery(value: string, paths: ReadonlySet<string>): Query {
  const input = value.trim()
  if (input.startsWith('>')) return { mode: 'commands', search: input.slice(1).trim() }
  if (!paths.has(input)) {
    const location = /^(.*?)(?::|#L)([1-9]\d{0,8})$/.exec(input)
    if (location) return { mode: 'files', search: location[1]!.trim(), line: Number(location[2]) }
  }
  return { mode: 'files', search: input }
}
