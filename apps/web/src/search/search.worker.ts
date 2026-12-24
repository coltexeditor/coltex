import { searchFiles, type SearchWorkerRequest, type SearchWorkerResponse } from './project-search.ts'

type SearchWorkerScope = {
  onmessage: ((event: MessageEvent<SearchWorkerRequest>) => void) | null
  postMessage(message: SearchWorkerResponse): void
}

const scope = self as unknown as SearchWorkerScope
let files: { path: string; content: string }[] = []

scope.onmessage = event => {
  const message = event.data
  if (message.files) files = message.files
  try {
    scope.postMessage({ id: message.id, result: searchFiles(files, message.options, message.limit) })
  } catch (err) {
    scope.postMessage({ id: message.id, error: err instanceof Error ? err.message : String(err) })
  }
}
