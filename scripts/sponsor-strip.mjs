// Pega la franja "PATROCINAN" con los logos sobre el flyer y la historia de Kilómetros de Sonrisas.
// Uso: node scripts/sponsor-strip.mjs <carpeta-salida> logo1.png logo2.png ...
// Genera <salida>/Kilometros-de-Sonrisas-flyer.jpg, <salida>/Kilometros-de-Sonrisas-historia.jpg
// y actualiza public/events/kilometros-de-sonrisas.jpg (flyer de la página y de la vista previa del link).
// La franja de la historia termina a 270 px del borde inferior, arriba de la barra de "Responder" de Instagram/WhatsApp.
import sharp from 'sharp'
import { join } from 'node:path'

const [out, ...logos] = process.argv.slice(2)
if (!out || !logos.length) { console.error('Uso: node scripts/sponsor-strip.mjs <carpeta-salida> logo1.png ...'); process.exit(1) }

const ASSETS = 'scripts/assets/kilometros-de-sonrisas'
// Coordenadas en pixeles de cada base: franja centrada entre top y bottom
const LAYOUTS = {
  flyer: { base: `${ASSETS}/flyer-base.jpg`, top: 2020, bottom: 2205, width: 0.8, file: 'Kilometros-de-Sonrisas-flyer.jpg' },
  historia: { base: `${ASSETS}/historia-base.jpg`, top: 1505, bottom: 1650, width: 0.86, file: 'Kilometros-de-Sonrisas-historia.jpg' },
}

async function strip(W, H, label) {
  const pad = Math.round(H * 0.07), labelH = Math.round(H * 0.15), gap = Math.round(H * 0.25)
  const slotH = H - pad * 2 - labelH - Math.round(H * 0.03)
  const slotW = Math.floor((W - pad * 2 - gap * (logos.length - 1)) / logos.length)
  const imgs = await Promise.all(logos.map(f => sharp(f).trim({ threshold: 10 }).resize(slotW, slotH, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true })))
  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${W}" height="${H}" rx="${Math.round(H * 0.18)}" fill="#ffffff" fill-opacity="0.97"/>
    <text x="${W / 2}" y="${pad + labelH * 0.8}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="${labelH * 0.85}" letter-spacing="${labelH * 0.18}" fill="#0f5132">${label}</text>
  </svg>`)
  const y0 = pad + labelH + Math.round(H * 0.03)
  return sharp(svg).composite(imgs.map(({ data, info }, i) => ({
    input: data,
    left: pad + i * (slotW + gap) + Math.round((slotW - info.width) / 2),
    top: y0 + Math.round((slotH - info.height) / 2),
  }))).png().toBuffer()
}

for (const L of Object.values(LAYOUTS)) {
  const meta = await sharp(L.base).metadata()
  const W = Math.round(meta.width * L.width), H = L.bottom - L.top
  const band = await strip(W, H, 'PATROCINAN')
  const img = sharp(L.base).composite([{ input: band, left: Math.round((meta.width - W) / 2), top: L.top }])
  const buf = await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer()
  await sharp(buf).toFile(join(out, L.file))
  if (L.file.includes('flyer')) await sharp(buf).resize({ width: 1200 }).jpeg({ quality: 82, mozjpeg: true }).toFile('public/events/kilometros-de-sonrisas.jpg')
  console.log('ok', join(out, L.file))
}
