import assert from 'node:assert/strict'
import test from 'node:test'
import { detectImage, InputError, readUploadedImage, type ApiRequest } from '../server/freshpoint.ts'

function request(buffer: Buffer): ApiRequest {
  return {
    method: 'POST',
    url: '/api/customers?view=photo',
    headers: { 'content-type': 'image/png' },
    async *[Symbol.asyncIterator]() { yield buffer },
  }
}

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16), Buffer.from([0xff, 0xd9])])
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(4),
  Buffer.from('IHDR'),
  Buffer.alloc(12),
])
const webp = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([16, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(8),
])

test('image detection uses file signatures, not the declared content type', () => {
  assert.equal(detectImage(jpeg), 'jpg')
  assert.equal(detectImage(png), 'png')
  assert.equal(detectImage(webp), 'webp')
  assert.equal(detectImage(Buffer.from('<svg onload="alert(1)"/>')), null)
  assert.equal(detectImage(Buffer.from([0xff, 0xd8, 0xff])), null)
})

test('uploaded images keep their detected extension and content type', async () => {
  assert.deepEqual(await readUploadedImage(request(png)), {
    buffer: png,
    extension: 'png',
    contentType: 'image/png',
  })
})

test('uploads reject empty, oversized and mislabelled files', async () => {
  await assert.rejects(readUploadedImage(request(Buffer.alloc(0))), InputError)
  await assert.rejects(readUploadedImage(request(Buffer.from('not an image'))), InputError)
  await assert.rejects(readUploadedImage(request(png), 8), InputError)
})
