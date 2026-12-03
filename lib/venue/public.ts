/** Forma pública de una noche de la cartelera (lo que el sitio puede mostrar). */
export function publicEvent(e: { slug: string; title: string; title_en: string | null; subtitle: string | null; description?: string | null; description_en?: string | null; genre: string | null; event_date: string; ends_at: string | null; image_url: string | null; lineup: unknown; price: number; currency: string; is_open: boolean }) {
  return {
    slug: e.slug, title: e.title, title_en: e.title_en, subtitle: e.subtitle, description: e.description ?? null, description_en: e.description_en ?? null, genre: e.genre,
    starts_at: e.event_date, ends_at: e.ends_at, image_url: e.image_url, lineup: Array.isArray(e.lineup) ? e.lineup : [],
    cover: Number(e.price) || 0, currency: e.currency, is_open: e.is_open,
  }
}
