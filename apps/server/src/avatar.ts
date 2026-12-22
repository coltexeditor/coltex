import { crc32, deflate } from 'node:zlib'
import { promisify } from 'node:util'
import { AVATAR_SIZE } from '@coltex/shared'

const compress = promisify(deflate)

function chunk(type: string, data: Buffer) {
  const result = Buffer.alloc(12 + data.length)
  result.writeUInt32BE(data.length)
  result.write(type, 4, 'ascii')
  data.copy(result, 8)
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4)
  return result
}

/** Encode only fixed-size RGBA samples. No client-supplied file headers, metadata or URLs. */
export async function avatarPng(pixels: Buffer): Promise<Buffer> {
  const stride = AVATAR_SIZE * 4
  const rows = Buffer.alloc((stride + 1) * AVATAR_SIZE)
  for (let i = 0; i < AVATAR_SIZE; i++) {
    // Filter type 0 followed by a single scanline.
    pixels.copy(rows, i * (stride + 1) + 1, i * stride, (i + 1) * stride)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(AVATAR_SIZE, 0)
  header.writeUInt32BE(AVATAR_SIZE, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', await compress(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
