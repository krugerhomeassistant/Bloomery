import { useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { t } from '../i18n'
import { Sheet } from './ui'

const size = 192
const path = '/api/profile/picture'

async function crop(file: File): Promise<ImageData> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const starts = (...bytes: number[]) => bytes.every((byte, i) => byte === header[i])
  const webp = starts(82, 73, 70, 70) && String.fromCharCode(...header.slice(8)) === 'WEBP'
  if (!webp && !starts(255, 216, 255) && !starts(137, 80, 78, 71, 13, 10, 26, 10)) throw new Error()

  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const side = Math.min(image.width, image.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
    return ctx.getImageData(0, 0, size, size)
  } finally {
    image.close()
  }
}

function Portrait({ pixels, initial }: { pixels: ImageData | null; initial: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (pixels) canvas.current?.getContext('2d')?.putImageData(pixels, 0, 0)
  }, [pixels])
  return pixels ? (
    <canvas className="size-full rounded-full bg-card" width={size} height={size} ref={canvas} />
  ) : (
    <span className="grid size-full place-items-center rounded-full bg-gradient-to-br from-pink-300 to-pink-500 font-black text-white">{initial}</span>
  )
}

export default function ProfilePicture({ userId, initial }: { userId: number; initial: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<ImageData | null>(null)
  const [preview, setPreview] = useState<ImageData | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!loading) return
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(path, {
          headers: { 'X-Profile-Id': String(userId) }, cache: 'no-store', signal: controller.signal,
        })
        if (!response.ok) throw new Error()
        const data = response.status === 204 ? null : new ImageData(new Uint8ClampedArray(await response.arrayBuffer()), size, size)
        if (!controller.signal.aborted) {
          setSaved(data)
          setFailed(false)
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [userId, loading])

  const choose = async (file: File) => {
    setError('')
    setPreview(null)
    if (file.size > 10 * 1024 * 1024) {
      setError(t('This file is too large. Choose an image up to 10 MiB.'))
      return
    }
    setBusy(true)
    try {
      setPreview(await crop(file))
    } catch {
      setError(t('Choose a valid JPEG, PNG or WebP image.'))
    } finally {
      setBusy(false)
    }
  }

  const close = () => {
    setOpen(false)
    setPreview(null)
    setError('')
  }

  const save = async (picture: ImageData | null) => {
    if (!picture && !confirm(t('Remove your profile picture?'))) return
    setBusy(true)
    try {
      const response = await fetch(path, {
        method: picture ? 'PUT' : 'DELETE',
        headers: { 'X-Profile-Id': String(userId), 'Content-Type': 'application/octet-stream' },
        body: picture ? new Uint8Array(picture.data) : undefined,
      })
      if (!response.ok) throw new Error()
      setSaved(picture)
      close()
    } catch {
      setError(t('Could not save your changes. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="relative size-14 shrink-0 text-2xl" aria-label={t('Profile picture')}
        aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Portrait pixels={saved} initial={initial} />
        <span className="absolute -bottom-1 -right-1 grid size-6 place-items-center rounded-full bg-ink text-card ring-2 ring-card">
          <Camera size={14} />
        </span>
      </button>
      <Sheet open={open} title={t('Profile picture')} onClose={() => { if (!busy) close() }}>
        <div className="space-y-3 px-5 pb-8 text-center [overflow-wrap:anywhere]">
          <div className="mx-auto size-36 text-5xl">
            <Portrait pixels={preview ?? saved} initial={initial} />
          </div>
          {loading ? <p>{t('Loading…')}</p> : failed ? (
            <button className="btn-ghost" onClick={() => setLoading(true)}>{t('Could not load the picture. Try again.')}</button>
          ) : (
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              <input ref={input} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void choose(file)
              }} />
              <button className="btn-ghost w-full" onClick={() => input.current?.click()}>
                {saved || preview ? t('Change picture') : t('Choose picture')}
              </button>
              <p className="text-sm text-muted">JPEG · PNG · WebP · ≤ 10 MiB</p>
              {error && <p role="alert" className="text-sm font-bold text-pink-800 dark:text-pink-200">{error}</p>}
              {preview ? (
                <button className="btn-primary w-full" onClick={() => save(preview)}>{t('Save')}</button>
              ) : saved && (
                <button className="btn-ghost w-full" onClick={() => save(null)}>{t('Remove picture')}</button>
              )}
              <button className="btn min-h-11 w-full" onClick={close}>{t('Cancel')}</button>
            </fieldset>
          )}
        </div>
      </Sheet>
    </>
  )
}
