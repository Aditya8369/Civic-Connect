// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compressImage } from './imageCompression'

function makeFile(name, type, size = 1024) {
  return new File([new Uint8Array(size)], name, { type })
}

describe('compressImage validation, scaling, and fallback (Issue #769)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  describe('A. Input validation', () => {
    it('returns original file for zero-byte, null, undefined, or non-image files', async () => {
      const readSpy = vi.fn()
      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL = readSpy
        }
      )

      const emptyImg = makeFile('empty.jpg', 'image/jpeg', 0)
      expect(await compressImage(emptyImg)).toBe(emptyImg)

      const pdfFile = makeFile('doc.pdf', 'application/pdf', 500)
      expect(await compressImage(pdfFile)).toBe(pdfFile)

      const unknownExt = makeFile('script.exe', '', 500)
      expect(await compressImage(unknownExt)).toBe(unknownExt)

      expect(await compressImage(null)).toBeNull()
      expect(await compressImage(undefined)).toBeUndefined()
      expect(readSpy).not.toHaveBeenCalled()
    })
  })

  describe('B. Scaling, clamping, and successful compression', () => {
    function setupSuccessMocks({ width = 2000, height = 1000 } = {}) {
      const drawImage = vi.fn()
      const toBlob = vi.fn((cb) => cb(new Blob(['compressed'], { type: 'image/jpeg' })))

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage })
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob)

      vi.stubGlobal(
        'FileReader',
        class {
          result = 'data:image/jpeg;base64,abc'
          readAsDataURL() {
            this.onload?.()
          }
        }
      )
      vi.stubGlobal(
        'Image',
        class {
          width = width
          height = height
          set src(_) {
            this.onload?.()
          }
        }
      )

      return { drawImage, toBlob }
    }

    it('scales down oversized images and never upscales smaller images', async () => {
      const { drawImage } = setupSuccessMocks({ width: 2560, height: 1280 })
      const largeFile = makeFile('large.png', 'image/png', 2048)

      const compressed = await compressImage(largeFile, { maxWidth: 1280 })
      expect(compressed).toBeInstanceOf(File)
      expect(compressed.name).toBe('large.png')
      expect(compressed.type).toBe('image/jpeg')
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1280, 640)

      vi.restoreAllMocks()
      const smallMocks = setupSuccessMocks({ width: 640, height: 480 })
      const smallFile = makeFile('small.jpg', '', 1024)
      await compressImage(smallFile, { maxWidth: 1280 })
      expect(smallMocks.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 640, 480)
    })

    it('clamps invalid maxWidth and quality options safely', async () => {
      const { drawImage, toBlob } = setupSuccessMocks({ width: 2560, height: 1280 })
      const file = makeFile('photo.jpg', 'image/jpeg', 1024)

      await compressImage(file, { maxWidth: -100, quality: 2.5 })
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1280, 640)
      expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 1)
    })
  })

  describe('C. Failure and fallback behavior', () => {
    it('falls back to original file when FileReader errors, aborts, or throws', async () => {
      const file = makeFile('photo.jpg', 'image/jpeg', 1024)

      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL() {
            this.onerror?.()
          }
        }
      )
      expect(await compressImage(file)).toBe(file)

      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL() {
            this.onabort?.()
          }
        }
      )
      expect(await compressImage(file)).toBe(file)

      vi.stubGlobal(
        'FileReader',
        class {
          readAsDataURL() {
            throw new Error('Read failed')
          }
        }
      )
      expect(await compressImage(file)).toBe(file)
    })

    it('falls back to original file when Image errors or canvas/toBlob fails', async () => {
      const file = makeFile('photo.jpg', 'image/jpeg', 1024)

      vi.stubGlobal(
        'FileReader',
        class {
          result = 'data:image/jpeg;base64,abc'
          readAsDataURL() {
            this.onload?.()
          }
        }
      )
      vi.stubGlobal(
        'Image',
        class {
          set src(_) {
            this.onerror?.()
          }
        }
      )
      expect(await compressImage(file)).toBe(file)

      vi.stubGlobal(
        'Image',
        class {
          width = 800
          height = 600
          set src(_) {
            this.onload?.()
          }
        }
      )
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
      expect(await compressImage(file)).toBe(file)

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        drawImage: vi.fn(),
      })
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(null))
      expect(await compressImage(file)).toBe(file)
    })
  })
})
