/** Marca de las reservas creadas desde el panel con un link de pago. */
export const PANEL_LINK_NOTE = 'Link del panel'
export const linkNote = (responsible: string) => `${PANEL_LINK_NOTE} · Responsable: ${responsible}`
export const responsibleOf = (notes: string | null | undefined) => notes?.startsWith(PANEL_LINK_NOTE) ? notes.split('Responsable: ')[1] ?? null : null
