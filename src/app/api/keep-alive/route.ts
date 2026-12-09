import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

// Free-tier Supabase pauses a project after 7 days without activity, which
// takes sign in down (see the 2026-12-09 outage). Vercel cron calls this daily
// (vercel.json) and it runs one small query so the project never goes idle.
//
// Vercel sends `Authorization: Bearer $CRON_SECRET` on cron requests when the
// CRON_SECRET environment variable is set on the project.

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'CRON_SECRET is not set' }, { status: 500 })
  }
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } }
  )

  try {
    // Row level security returns no rows to the anon key; the query still
    // reaches Postgres, which is what counts as activity.
    const { error } = await supabase.from('rules').select('id').limit(1)
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 502 })
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error'
    return NextResponse.json({ ok: false, error: message }, { status: 502 })
  }

  return NextResponse.json({ ok: true })
}
