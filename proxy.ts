import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresca la sesión — crítico para SSR
  const { data: { user } } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl
  const publicPaths = ['/', '/login', '/register', '/payment', '/onboarding', '/comprar', '/api/', '/_next/', '/favicon', '/auth/', '/p/', '/book/', '/deposit/', '/oferta/', '/pedir/', '/carrera/', '/registro/', '/privacidad', '/terminos', '/barberias', '/salones', '/restaurantes', '/google', '/robots', '/sitemap', '/opengraph-image', '/twitter-image', '/icon', '/apple-icon', '/manifest']
  const isPublic = publicPaths.some(p => pathname === p || (p !== '/' && pathname.startsWith(p)))

  // No autenticado en ruta protegida → login
  if (!user && !isPublic) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.png|.*\\.jpg|.*\\.jpeg|.*\\.svg|.*\\.ico|.*\\.webp|.*\\.mp4|.*\\.webm).*)'],
}
