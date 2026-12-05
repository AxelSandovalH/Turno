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
  // Logos sin franja entre el oso y el tren, debajo de "Organizan". En la historia terminan a 220 px del borde (arriba de la barra de "Responder").
  flyer: { base: `${ASSETS}/flyer-base.jpg`, snow: { left: 530, right: 1215, top: 2008, bottom: 2236 }, file: 'Kilometros-de-Sonrisas-flyer.jpg' },
  historia: { base: `${ASSETS}/historia-base.jpg`, snow: { left: 375, right: 800, top: 1497, bottom: 1700, last: { left: 375, right: 670 } }, file: 'Kilometros-de-Sonrisas-historia.jpg' },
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

// Logos sin fondo en filas justificadas (cada fila ocupa todo el ancho), sobre un velo blanco que se funde con la nieve
async function snowLayer(meta, z) {
  const W = z.right - z.left, H = z.bottom - z.top
  const labelH = Math.round(H * 0.075), gy = Math.round(H * 0.045), gx = Math.round(W * 0.04)
  // Velo blanco radial: se desvanece hacia los bordes, sin orillas marcadas
  const vw = Math.round(W * 1.35), vh = Math.round(H * 1.6), op = z.veil ?? 0.92
  const veil = Buffer.from(`<svg width="${vw}" height="${vh}" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="g" cx="50%" cy="50%" r="50%">
    <stop offset="0" stop-color="#fff" stop-opacity="${op}"/><stop offset="0.6" stop-color="#fff" stop-opacity="${op}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="${vw / 2}" cy="${vh / 2}" rx="${vw / 2}" ry="${vh / 2}" fill="url(#g)"/></svg>`)
  const label = Buffer.from(`<svg width="${W}" height="${labelH}" xmlns="http://www.w3.org/2000/svg"><text x="${W / 2}" y="${labelH * 0.82}" text-anchor="middle" font-family="Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="${labelH * 0.85}" letter-spacing="${labelH * 0.2}" fill="#0f5132">PATROCINAN</text></svg>`)

  const trimmed = await Promise.all(logos.map(f => sharp(f).trim({ threshold: 10 }).png().toBuffer({ resolveWithObject: true })))
  // Los logos cuadrados se ven más chicos que los anchos a la misma altura: se les da un poco más de alto
  const items = trimmed.map(({ data, info }) => { const a = info.width / info.height; return { data, a, k: Math.min(1.3, Math.max(0.8, Math.pow(2 / a, 0.3))) } })
  const n = items.length, avail = H - labelH - gy
  // Prueba todas las formas de partir la lista (en orden) en 1 a 3 filas y se queda con la que da el logo más chico más grande
  // (todos parejos y visibles). z.last: ancho libre de la última fila cuando algo la estorba (el tren en la historia)
  let best = null
  const tryRows = rows => {
    const rowH = (avail - gy * (rows.length - 1)) / rows.length
    let area = 0, min = Infinity
    const sized = rows.map((r, ri) => {
      const zone = ri === rows.length - 1 && rows.length > 1 && z.last ? z.last : z, RW = zone.right - zone.left
      const maxK = Math.max(...r.map(i => items[i].k)), sumW = r.reduce((s, i) => s + items[i].a * items[i].k, 0)
      const h = Math.min(rowH / maxK, (RW - gx * (r.length - 1)) / sumW)
      r.forEach(i => { const hh = h * items[i].k; area += hh * hh * items[i].a })
      min = Math.min(min, h)
      return { r, h, zone }
    })
    const score = min * 1e6 + area
    if (!best || score > best.score) best = { score, sized, rowH }
  }
  for (let c1 = 1; c1 <= n; c1++) {
    if (c1 === n) tryRows([[...Array(n).keys()]])
    for (let c2 = c1 + 1; c2 <= n; c2++) {
      const r1 = [...Array(c1).keys()], r2 = [...Array(c2 - c1).keys()].map(i => i + c1), r3 = [...Array(n - c2).keys()].map(i => i + c2)
      tryRows(r3.length ? [r1, r2, r3] : [r1, r2])
    }
  }
  const layers = []
  let y = z.top + labelH + gy
  for (const { r, h, zone } of best.sized) {
    const RW = zone.right - zone.left
    const ws = r.map(i => Math.round(items[i].a * h * items[i].k)), total = ws.reduce((s, w) => s + w, 0) + gx * (r.length - 1)
    const free = RW - total, gap = gx + (r.length > 1 ? Math.min(free / (r.length - 1), gx * 2) : 0)
    let x = zone.left + Math.round((RW - (total - gx * (r.length - 1) + gap * (r.length - 1))) / 2)
    for (const [j, i] of r.entries()) {
      const hh = Math.round(h * items[i].k), buf = await sharp(items[i].data).resize(ws[j], hh, { fit: 'inside' }).png().toBuffer()
      layers.push({ input: buf, left: Math.round(x), top: Math.round(y + (best.rowH - hh) / 2) })
      x += ws[j] + gap
    }
    y += best.rowH + gy
  }
  return [{ input: veil, left: z.left - Math.round((vw - W) / 2), top: z.top - Math.round((vh - H) / 2) }, { input: label, left: z.left, top: z.top }, ...layers]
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
