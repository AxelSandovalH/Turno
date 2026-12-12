/** Teléfono mexicano de 10 dígitos con separación telefónica: 314 159 2653. Acepta pegados con +52 / 52 y quita lo que no sea dígito. */
export function formatMxPhone(v: string): string {
  let d = v.replace(/\D/g, '')
  if (d.length > 10 && d.startsWith('52')) d = d.slice(2)
  d = d.slice(0, 10)
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].filter(Boolean).join(' ')
}
