import { randomUUID } from 'node:crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import {
  AuthError, ForbiddenError, InputError, readUploadedImage, recordAudit, requireAdmin, send,
  type ApiRequest, type ApiResponse,
} from '../server/freshpoint.js'
import { r2Config, r2Url } from '../server/r2.js'

export const config = {
  api: { bodyParser: false },
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })

    const actor = await requireAdmin(req)
    const { client, bucket, publicBase } = r2Config()

    const url = new URL(req.url ?? '', 'http://localhost')
    const folder = url.searchParams.get('folder') ?? 'products'
    if (folder !== 'products' && folder !== 'brand') throw new InputError('Choose a valid image folder.')

    const { buffer, contentType, extension } = await readUploadedImage(req)
    const key = `${folder}/${randomUUID()}.${extension}`

    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }))

    await recordAudit(actor, 'image.upload', folder, key, { contentType })
    return send(res, 200, { ok: true, key, url: r2Url(publicBase, key) })
  } catch (error) {
    if (error instanceof AuthError || error instanceof ForbiddenError) {
      return send(res, error instanceof AuthError ? 401 : 403, { error: error.message })
    }
    if (error instanceof InputError) return send(res, 400, { error: error.message })
    console.error('Upload API failed:', error)
    return send(res, 500, { error: 'We could not upload the image. Please try again.' })
  }
}
