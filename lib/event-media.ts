export interface GalleryItem { src: string; alt?: string; pos?: string }

const VIDEO_RE = /\.(mp4|webm)$/i

/**
 * Una entrada de la galería de un evento que sea .mp4/.webm es su video de fondo (vertical, con audio),
 * no una foto. El póster es el .jpg con el mismo nombre junto al video: /events/x/bg.mp4 → /events/x/bg.jpg.
 */
export function splitGallery(gallery: GalleryItem[]) {
  const video = gallery.find(g => VIDEO_RE.test(g.src))
  return {
    photos: gallery.filter(g => !VIDEO_RE.test(g.src)),
    video: video ? { src: video.src, poster: video.src.replace(VIDEO_RE, '.jpg') } : null,
  }
}
