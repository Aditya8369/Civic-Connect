const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|bmp|avif)$/i
const MAX_SAFE_WIDTH = 16384

export async function compressImage(
  file,
  { maxWidth = 1280, quality = 0.78, defaultFilename = 'image.jpg' } = {}
) {
  if (!file || typeof file !== 'object' || typeof file.size !== 'number' || file.size <= 0) {
    return file
  }

  const mime = typeof file.type === 'string' ? file.type.trim().toLowerCase() : ''
  if (mime && !mime.startsWith('image/')) {
    return file
  }
  if (!mime && !ALLOWED_IMAGE_EXTENSIONS.test(file.name || '')) {
    return file
  }

  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof FileReader === 'undefined'
  ) {
    return file
  }

  const effectiveMaxWidth =
    typeof maxWidth === 'number' && Number.isFinite(maxWidth) && maxWidth > 0
      ? Math.min(maxWidth, MAX_SAFE_WIDTH)
      : 1280

  const effectiveQuality =
    typeof quality === 'number' && Number.isFinite(quality)
      ? Math.min(1, Math.max(0, quality))
      : 0.78

  return new Promise((resolve) => {
    let settled = false
    const finish = (result) => {
      if (!settled) {
        settled = true
        resolve(result)
      }
    }

    let reader
    try {
      reader = new FileReader()
    } catch {
      finish(file)
      return
    }

    reader.onload = () => {
      let img
      try {
        img = new Image()
      } catch {
        finish(file)
        return
      }

      img.onload = () => {
        try {
          if (
            !Number.isFinite(img.width) ||
            !Number.isFinite(img.height) ||
            img.width <= 0 ||
            img.height <= 0
          ) {
            finish(file)
            return
          }

          const scale = img.width > effectiveMaxWidth ? effectiveMaxWidth / img.width : 1
          const width = Math.max(1, Math.round(img.width * scale))
          const height = Math.max(1, Math.round(img.height * scale))

          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            finish(file)
            return
          }

          ctx.drawImage(img, 0, 0, width, height)
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                finish(file)
                return
              }
              finish(
                new File([blob], file.name || defaultFilename, {
                  type: 'image/jpeg',
                })
              )
            },
            'image/jpeg',
            effectiveQuality
          )
        } catch {
          finish(file)
        }
      }

      img.onerror = () => finish(file)
      try {
        img.src = reader.result
      } catch {
        finish(file)
      }
    }

    reader.onerror = () => finish(file)
    reader.onabort = () => finish(file)

    try {
      reader.readAsDataURL(file)
    } catch {
      finish(file)
    }
  })
}
