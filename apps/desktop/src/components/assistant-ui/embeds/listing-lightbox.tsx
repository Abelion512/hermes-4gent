'use client'

import { ImageLightbox } from '@/components/chat/zoomable-image'
import { useImageDownload } from '@/hooks/use-image-download'
import { useI18n } from '@/i18n'

/**
 * The shared photo viewer for listing cards: the core lightbox plus ← / →
 * paging across the whole set. `openAt` null means closed.
 */
export function ListingLightbox({
  alt,
  images,
  onOpenAt,
  openAt
}: {
  alt: string
  images: string[]
  onOpenAt: (index: number | null) => void
  openAt: number | null
}) {
  const { t } = useI18n()
  const position = openAt === null ? 0 : Math.max(0, Math.min(openAt, images.length - 1))
  const { download, saving } = useImageDownload(images[position])

  if (images.length === 0) {
    return null
  }

  const gallery =
    images.length < 2
      ? undefined
      : {
          next: images[(position + 1) % images.length],
          onStep: (src: string) => onOpenAt(images.indexOf(src)),
          previous: images[(position - 1 + images.length) % images.length]
        }

  return (
    <ImageLightbox
      alt={alt}
      copy={t.desktop}
      gallery={gallery}
      onClick={download}
      onOpenChange={open => onOpenAt(open ? position : null)}
      open={openAt !== null}
      saving={saving}
      src={images[position]}
    />
  )
}
