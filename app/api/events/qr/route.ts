import QRCode from 'qrcode'

/** QR con solo el folio (sin datos personales), para el mensaje de WhatsApp y la pantalla de confirmación. */
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get('code') ?? ''
  if (!/^[A-Z]{1,5}-\d{4,6}$/.test(code)) return new Response('Folio inválido', { status: 400 })
  const png = await QRCode.toBuffer(code, { width: 512, margin: 2, errorCorrectionLevel: 'M' })
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } })
}
