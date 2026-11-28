export type PreparedImage = { blob: Blob; type: string }

/**
 * Decode any image the browser can read, then downscale and re-encode it so
 * uploads stay small regardless of the original format, dimensions or weight.
 */
export async function prepareImage(
  file: File,
  maxEdge: number,
  quality = 0.82,
): Promise<PreparedImage> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      throw new Error('We couldn’t read that photo. Try another image.')
    }
  }

  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is not available in this browser.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

    const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
    const webp = await encode('image/webp')
    if (webp?.type === 'image/webp') return { blob: webp, type: 'image/webp' }
    const jpeg = await encode('image/jpeg')
    if (!jpeg) throw new Error('We couldn’t resize that photo. Try another image.')
    return { blob: jpeg, type: 'image/jpeg' }
  } finally {
    bitmap.close()
  }
}
