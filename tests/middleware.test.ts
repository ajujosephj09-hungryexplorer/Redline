import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

// Outage of 2026-12-09: the Supabase project was paused, its hostname stopped
// resolving, and getUser() retried until Vercel killed the middleware (504 on
// every page). These tests pin the middleware to fail fast instead.

const getUser = vi.fn()

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser } })),
}))

async function loadMiddleware() {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key')
  return (await import('@/middleware')).middleware
}

function req(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

const hang = () => new Promise(() => {})

describe('middleware — Supabase unreachable', () => {
  beforeEach(() => {
    getUser.mockReset()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('serves public pages without calling Supabase', async () => {
    getUser.mockImplementation(hang)
    const middleware = await loadMiddleware()

    for (const path of ['/', '/analyze', '/library', '/api/analyze']) {
      const res = await middleware(req(path))
      expect(res.status).toBe(200)
    }
    expect(getUser).not.toHaveBeenCalled()
  })

  it('redirects a protected path to /login when getUser hangs', async () => {
    getUser.mockImplementation(hang)
    const middleware = await loadMiddleware()

    const pending = middleware(req('/dashboard'))
    await vi.advanceTimersByTimeAsync(5000)
    const res = await pending

    expect(res.headers.get('location')).toBe('http://localhost/login')
  })

  it('renders /login when getUser hangs', async () => {
    getUser.mockImplementation(hang)
    const middleware = await loadMiddleware()

    const pending = middleware(req('/login'))
    await vi.advanceTimersByTimeAsync(5000)
    const res = await pending

    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })

  it('redirects a protected path to /login when getUser rejects', async () => {
    getUser.mockRejectedValue(new Error('fetch failed'))
    const middleware = await loadMiddleware()

    const res = await middleware(req('/dashboard'))
    expect(res.headers.get('location')).toBe('http://localhost/login')
  })
})

describe('middleware — Supabase reachable', () => {
  beforeEach(() => getUser.mockReset())
  afterEach(() => vi.unstubAllEnvs())

  it('lets a signed-in user reach /dashboard', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } } })
    const middleware = await loadMiddleware()

    const res = await middleware(req('/dashboard'))
    expect(res.status).toBe(200)
    expect(res.headers.get('location')).toBeNull()
  })

  it('sends a signed-in user from /login to /dashboard', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } } })
    const middleware = await loadMiddleware()

    const res = await middleware(req('/login'))
    expect(res.headers.get('location')).toBe('http://localhost/dashboard')
  })

  it('sends a signed-out user from /dashboard to /login', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    const middleware = await loadMiddleware()

    const res = await middleware(req('/dashboard/documents/abc'))
    expect(res.headers.get('location')).toBe('http://localhost/login')
  })
})
