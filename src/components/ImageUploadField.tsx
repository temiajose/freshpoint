import { useRef, useState, type ChangeEvent } from 'react'
import { imageUrl } from '../lib/assets'
import { prepareImage } from '../lib/resize-image'
import { supabase } from '../lib/supabase'

type ImageUploadFieldProps = {
  label: string
  value: string
  onChange: (key: string) => void
  folder: 'products' | 'brand'
  hint?: string
}

export function ImageUploadField({ label, value, onChange, folder, hint }: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const preview = imageUrl(value)

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    setUploading(true)
    try {
      const prepared = await prepareImage(file, folder === 'brand' ? 1600 : 900)
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      const response = await fetch(`/api/uploads?folder=${encodeURIComponent(folder)}`, {
        method: 'POST',
        headers: {
          'Content-Type': prepared.type,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: prepared.blob,
      })
      const result = await response.json().catch(() => ({})) as { key?: string; error?: string }
      if (!response.ok || !result.key) throw new Error(result.error || 'We could not upload that image.')
      onChange(result.key)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'We could not upload that image.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="field image-upload">
      <span className="image-upload__label">{label}</span>
      <div className="image-upload__body">
        <div className="image-upload__preview" aria-hidden="true">
          {preview ? <img src={preview} alt="" /> : <span>No image</span>}
        </div>
        <div className="image-upload__actions">
          <input
            ref={inputRef}
            className="image-upload__input"
            type="file"
            accept="image/*"
            onChange={(event) => void handleFile(event)}
            aria-label={label}
          />
          <button
            className="btn btn--outline btn--small"
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? 'Uploading…' : value ? 'Replace image' : 'Upload image'}
          </button>
          {value ? (
            <button className="btn btn--ghost btn--small" type="button" onClick={() => onChange('')} disabled={uploading}>
              Remove image
            </button>
          ) : null}
          <small>{value ? 'Image uploaded.' : hint ?? 'Any photo — resized automatically for the web.'}</small>
        </div>
      </div>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  )
}
