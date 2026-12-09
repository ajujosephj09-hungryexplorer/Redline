import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import type { NextRequest } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
const isConfigured = Boolean(supabaseUrl && supabaseAnonKey)

const protectedPaths = ['/dashboard']
const authPaths = ['/login', '/signup']

// Vercel kills middleware that hasn't responded within its time limit, which
// takes the whole site down with a 504. Give up on Supabase well before that.
const AUTH_TIMEOUT_MS = 3000

// Resolves to the signed-in user, or null if signed out, unreachable or slow.
async function getUserOrNull(supabase: SupabaseClient) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), AUTH_TIMEOUT_MS)
  })
  const lookup = supabase.auth
    .getUser()
    .then(({ data }) => data.user)
    .catch(() => null)
  try {
    return await Promise.race([lookup, timeout])
  } finally {
    clearTimeout(timer)
  }
}

export async function middleware(request: NextRequest) {
  // When Supabase is not configured:
  // - In production, return 503 so protected routes are never silently open.
  // - In development, let everything through so the app runs without credentials.
  if (!isConfigured) {
    if (process.env.NODE_ENV === 'production') {
      return new NextResponse('Service unavailable: authentication is not configured.', {
        status: 503,
      })
    }
    return NextResponse.next()
  }

  const pathname = request.nextUrl.pathname
  const isProtected = protectedPaths.some((p) => pathname.startsWith(p))
  const isAuthPage = authPaths.some((p) => pathname.startsWith(p))

  // Only these routes need to know who the user is. Every other page renders
  // without waiting on Supabase, so a Supabase outage cannot take them down.
  if (!isProtected && !isAuthPage) {
    return NextResponse.next()
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  })

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        )
        response = NextResponse.next({
          request: { headers: request.headers },
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        )
      },
    },
  })

  // Refresh the session — this keeps the auth cookie alive
  const user = await getUserOrNull(supabase)

  // Protected routes: redirect unauthenticated users to /login
  if (!user && isProtected) {
    const loginUrl = request.nextUrl.clone()
    loginUrl.pathname = '/login'
    return NextResponse.redirect(loginUrl)
  }

  // Auth routes: redirect authenticated users to /dashboard
  if (user && isAuthPage) {
    const dashboardUrl = request.nextUrl.clone()
    dashboardUrl.pathname = '/dashboard'
    return NextResponse.redirect(dashboardUrl)
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all routes except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * - public folder assets
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
