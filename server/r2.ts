import { S3Client } from '@aws-sdk/client-s3'

export function r2Config() {
  const accountId = process.env.R2_ACCOUNT_ID
  const bucket = process.env.R2_BUCKET
  const accessKeyId = process.env.R2_ACCESS_KEY_ID
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY
  if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error('Image storage is not configured')
  }

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  })
  const publicBase = (process.env.VITE_R2_PUBLIC_BASE_URL ?? '').replace(/\/+$/, '')
  return { client, bucket, publicBase }
}

export function r2Url(publicBase: string, key: string) {
  return publicBase ? `${publicBase}/${key}` : ''
}
