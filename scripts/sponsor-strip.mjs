// Pega la franja "PATROCINAN" con los logos sobre el flyer y la historia de Kilómetros de Sonrisas.
// Uso: node scripts/sponsor-strip.mjs [--preview] <carpeta-salida> logo1.png logo2.png ...
// Genera <salida>/Kilometros-de-Sonrisas-flyer.jpg, <salida>/Kilometros-de-Sonrisas-historia.jpg
// y actualiza public/events/kilometros-de-sonrisas.jpg (flyer de la página y de la vista previa del link).
// La franja de la historia termina a 270 px del borde inferior, arriba de la barra de "Responder" de Instagram/WhatsApp.
import sharp from 'sharp'
import { join } from 'node:path'

const args = process.argv.slice(2)
const preview = args.includes('--preview')  // solo genera los archivos, sin tocar el flyer de la página
const [out, ...logos] = args.filter(a => a !== '--preview')
if (!out || !logos.length) { console.error('Uso: node scripts/sponsor-strip.mjs <carpeta-salida> logo1.png ...'); process.exit(1) }

const ASSETS = 'scripts/assets/kilometros-de-sonrisas'
// Coordenadas en pixeles de cada base: franja centrada entre top y bottom
const LAYOUTS = {
  // Logos sin franja sobre la nieve de abajo. En la historia terminan a 280 px del borde (arriba de la barra de "Responder").
  flyer: { base: `${ASSETS}/flyer-base.jpg`, snow: { left: 330, right: 1462, top: 1800, bottom: 2190, cols: 3, veil: 0.35 }, file: 'Kilometros-de-Sonrisas-flyer.jpg' },
  historia: { base: `${ASSETS}/historia-base.jpg`, snow: { left: 90, right: 990, top: 1240, bottom: 1640, cols: 3, veil: 0 }, file: 'Kilometros-de-Sonrisas-historia.jpg' },
}

async function strip(W, H, label) {
  // Hasta 6 logos en una fila (la franja es baja: en dos filas quedan diminutos); con más, dos filas
  const cols = logos.length <= 6 ? logos.length : Math.ceil(logos.length / 2), rows = Math.ceil(logos.length / cols)
  const pad = Math.round(H * 0.07), labelH = Math.round(H * (rows > 1 ? 0.11 : 0.15)), gap = Math.round(H * 0.06), colGap = Math.round(H * (rows > 1 ? 0.2 : logos.length > 4 ? 0.18 : 0.25))
  const slotH = Math.floor((H - pad * 2 - labelH - gap * rows) / rows)
  const slotW = Math.floor((W - pad * 2 - colGap * (cols - 1)) / cols)
  const imgs = await Promise.all(logos.map(f => sharp(f).trim({ threshold: 10 }).resize(slotW, slotH, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true })))
  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <rect width="${W}" height="${H}" rx="${Math.round(Math.min(H, 160) * 0.18)}" fill="#ffffff" fill-opacity="0.97"/>
    <text x="${W / 2}" y="${pad + labelH * 0.8}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="${labelH * 0.85}" letter-spacing="${labelH * 0.18}" fill="#0f5132">${label}</text>
  </svg>`)
  const y0 = pad + labelH + gap
  return sharp(svg).composite(imgs.map(({ data, info }, i) => {
    const r = Math.floor(i / cols), inRow = r === rows - 1 ? logos.length - r * cols : cols
    const x0 = pad + Math.round(((cols - inRow) * (slotW + colGap)) / 2)  // centra la última fila si viene incompleta
    return {
      input: data,
      left: x0 + (i % cols) * (slotW + colGap) + Math.round((slotW - info.width) / 2),
      top: y0 + r * (slotH + gap) + Math.round((slotH - info.height) / 2),
    }
  })).png().toBuffer()
}

// Logos sin fondo en una cuadrícula, sobre un velo blanco difuminado que se funde con la nieve
async function snowLayer(meta, z) {
  const W = z.right - z.left, H = z.bottom - z.top, cols = Math.min(z.cols, logos.length), rows = Math.ceil(logos.length / cols)
  const gx = Math.round(W * 0.05), gy = Math.round(H * 0.07), labelH = Math.round(H * 0.09)
  const slotW = Math.floor((W - gx * (cols - 1)) / cols), slotH = Math.floor((H - labelH - gy * rows) / rows)
  const blur = 30, veil = await sharp(Buffer.from(`<svg width="${W + blur * 4}" height="${H + blur * 4}" xmlns="http://www.w3.org/2000/svg">
    <rect x="${blur * 2}" y="${blur * 2}" width="${W}" height="${H + blur * 2}" rx="${blur}" fill="#ffffff" fill-opacity="${z.veil ?? 0.9}"/></svg>`)).blur(blur).png().toBuffer()
  const label = Buffer.from(`<svg width="${W}" height="${labelH}" xmlns="http://www.w3.org/2000/svg"><text x="${W / 2}" y="${labelH * 0.82}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="${labelH * 0.85}" letter-spacing="${labelH * 0.2}" fill="#0f5132">PATROCINAN</text></svg>`)
  const imgs = await Promise.all(logos.map(f => sharp(f).trim({ threshold: 10 }).resize(slotW, slotH, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true })))
  return [
    { input: veil, left: z.left - blur * 2, top: z.top - blur * 2 },
    { input: label, left: z.left, top: z.top },
    ...imgs.map(({ data, info }, i) => {
      const r = Math.floor(i / cols), inRow = r === rows - 1 ? logos.length - r * cols : cols
      const x0 = z.left + Math.round(((cols - inRow) * (slotW + gx)) / 2)
      return { input: data, left: x0 + (i % cols) * (slotW + gx) + Math.round((slotW - info.width) / 2), top: z.top + labelH + gy + r * (slotH + gy) + Math.round((slotH - info.height) / 2) }
    }),
  ]
}

for (const L of Object.values(LAYOUTS)) {
  const meta = await sharp(L.base).metadata()
  let layers
  if (L.snow) layers = await snowLayer(meta, L.snow)
  else {
    const W = Math.round(meta.width * L.width), H = L.bottom - L.top
    layers = [{ input: await strip(W, H, 'PATROCINAN'), left: Math.round((meta.width - W) / 2), top: L.top }]
  }
  const img = sharp(L.base).composite(layers)
  const buf = await img.jpeg({ quality: 90, mozjpeg: true }).toBuffer()
  await sharp(buf).toFile(join(out, L.file))
  if (L.file.includes('flyer') && !preview) await sharp(buf).resize({ width: 1200 }).jpeg({ quality: 82, mozjpeg: true }).toFile('public/events/kilometros-de-sonrisas.jpg')
  console.log('ok', join(out, L.file))
}
