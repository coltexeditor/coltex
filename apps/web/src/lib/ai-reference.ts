/** Only link exact text files in this project, never guessed basenames or external URLs. */
export function aiReference(value: string, paths: ReadonlySet<string>) {
  if (paths.has(value)) return { path: value }
  const match = /^(.+?)(?::|#L| L)([1-9]\d{0,8})(?:[-–]L?\d+)?$/.exec(value)
  if (!match || !paths.has(match[1]!)) return undefined
  return { path: match[1]!, line: Number(match[2]) }
}
