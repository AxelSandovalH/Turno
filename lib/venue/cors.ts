import { NextResponse } from 'next/server'

/**
 * CORS de la API pública de venues. Pueden llamar el panel mismo, los orígenes de VENUE_ALLOWED_ORIGINS (coma)
 * y los que cada negocio declare en venue_settings.allowed_origins. Sin Origin (servidor a servidor) no aplica.
 */
export function corsHeaders(req: Request, extra: string[] = []): Record<string, string> {
  const origin = req.headers.get('origin')
  if (!origin) return {}
  const env = (process.env.VENUE_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const allowed = [...env, ...extra, process.env.NEXT_PUBLIC_APP_URL ?? '']
  if (!allowed.includes(origin)) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

export function json(req: Request, body: unknown, init: { status?: number; origins?: string[]; cache?: string } = {}) {
  return NextResponse.json(body, {
    status: init.status ?? 200,
    headers: { ...corsHeaders(req, init.origins), 'Cache-Control': init.cache ?? 'no-store' },
  })
}

export function preflight(req: Request, origins?: unknown) {
  // Como handler directo de Next, el segundo argumento es el contexto de la ruta, no una lista
  return new NextResponse(null, { status: 204, headers: corsHeaders(req, Array.isArray(origins) ? origins : []) })
}
