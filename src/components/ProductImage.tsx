import { useState } from 'react'
import { imageUrl, thumbnailUrl } from '../lib/assets'

type ProductImageProps = {
  image?: string | null
  emoji?: string
  className?: string
  alt?: string
}

export function ProductImage({ image, emoji, className = '', alt = '' }: ProductImageProps) {
  const [attempt, setAttempt] = useState(0)
  const full = imageUrl(image)
  const thumb = thumbnailUrl(image)
  const candidates = thumb && thumb !== full ? [thumb, full] : full ? [full] : []
  const src = candidates[attempt]

  if (!src) {
    if (emoji) return <span className={`product-image-fallback ${className}`.trim()} aria-hidden="true">{emoji}</span>
    return <span className={`product-image-placeholder ${className}`.trim()} aria-hidden="true" />
  }
  return (
    <img
      className={`product-image ${className}`.trim()}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setAttempt((value) => value + 1)}
    />
  )
}
