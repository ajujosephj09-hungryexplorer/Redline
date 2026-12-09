import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Free-tier Supabase pauses a project after 7 days without activity. A daily
// Vercel cron calls /api/keep-alive, which runs one small database query.

const limit = vi.fn()
const select = vi.fn(() => ({ limit }))
const from = vi.fn(() => ({ select }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ from })),
}))

async function loadRoute() {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key')
  return (await import('@/app/api/keep-alive/route')).GET
}

function req(authorization?: string) {
  return new Request('http://localhost/api/keep-alive', {
    headers: authorization ? { authorization } : {},
  })
}

describe('GET /api/keep-alive', () => {
  beforeEach(() => {
    limit.mockReset()
    from.mockClear()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('queries the database when called with the cron secret', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    limit.mockResolvedValue({ data: [], error: null })
    const GET = await loadRoute()

    const res = await GET(req('Bearer s3cret'))

    expect(res.status).toBe(200)
    expect(from).toHaveBeenCalledWith('rules')
    expect(limit).toHaveBeenCalledWith(1)
  })

  it('rejects a request without the cron secret', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    const GET = await loadRoute()

    expect((await GET(req())).status).toBe(401)
    expect((await GET(req('Bearer wrong'))).status).toBe(401)
    expect(from).not.toHaveBeenCalled()
  })

  it('refuses to run when CRON_SECRET is not set', async () => {
    vi.stubEnv('CRON_SECRET', '')
    const GET = await loadRoute()

    // "Bearer " with an empty secret must not slip through
    expect((await GET(req('Bearer '))).status).toBe(500)
    expect(from).not.toHaveBeenCalled()
  })

  it('reports failure when the database query errors', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    limit.mockResolvedValue({ data: null, error: { message: 'paused' } })
    const GET = await loadRoute()

    expect((await GET(req('Bearer s3cret'))).status).toBe(502)
  })

  it('reports failure when Supabase is unreachable', async () => {
    vi.stubEnv('CRON_SECRET', 's3cret')
    limit.mockRejectedValue(new Error('fetch failed'))
    const GET = await loadRoute()

    expect((await GET(req('Bearer s3cret'))).status).toBe(502)
  })
})
