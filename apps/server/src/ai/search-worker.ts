import { parentPort, workerData } from 'node:worker_threads'

parentPort!.on('message', ({ content, limit }: { content: string; limit: number }) => {
  try {
    const pattern = new RegExp(workerData)
    let total = 0
    const hits: string[] = []
    for (const [index, line] of content.split('\n').entries()) {
      if (!pattern.test(line)) continue
      total++
      if (hits.length < limit) hits.push(`${index + 1}: ${line.trim().slice(0, 200)}`)
    }
    parentPort!.postMessage({ total, hits })
  } catch (err) {
    parentPort!.postMessage({ error: 'Invalid regular expression: ' + (err as Error).message })
  }
})
