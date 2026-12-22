import { constants, type ReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { TEXT_OUTPUT } from '@coltex/shared'
import yazl from 'yazl'
import { NotFoundError } from '../errors.ts'

/** Pin the small, fixed set of files before streaming. A later build may prune
 * this directory while the client is downloading the archive. */
export async function buildFilesZip(dir: string): Promise<Readable> {
  const files = new Map<string, ReadStream>()
  const close = () => { for (const stream of files.values()) stream.destroy() }
  try {
    for (const name of Object.values(TEXT_OUTPUT)) {
      const handle = await open(path.join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT' && error.code !== 'ELOOP') throw error
        })
      if (!handle) continue
      try {
        if ((await handle.stat()).isFile()) files.set(name, handle.createReadStream())
      } finally {
        if (!files.has(name)) await handle.close()
      }
    }
    if (!files.size) throw new NotFoundError('No build files available')
    const zip = new yazl.ZipFile()
    const output = zip.outputStream as Readable
    output.once('close', close)
    zip.on('error', err => output.destroy(err))
    for (const [name, file] of files) {
      file.on('error', err => output.destroy(err))
      zip.addReadStream(file, name)
    }
    zip.end()
    return output
  } catch (err) {
    close()
    throw err
  }
}
