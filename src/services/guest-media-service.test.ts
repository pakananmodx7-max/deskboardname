import { describe, expect, it } from 'vitest'

import { DEMO_STUDENTS } from '@/demo/students'
import { isSupabaseConfigured } from '@/lib/supabase'
import { getGuestTracks, openGuestLibrary } from '@/services/guest-media-service'

// Runs in demo mode (no Supabase env in tests): the demo roster's numbers open the library.
describe.skipIf(isSupabaseConfigured)('guest media library service (demo mode)', () => {
  it('lists the four subjects', async () => {
    expect((await getGuestTracks()).map((t) => t.code)).toEqual(['thai_history_m1', 'world_history_m6', 'social_m2', 'social_m5'])
  })

  it('opens a subject for a number that exists, with the course site first', async () => {
    const res = await openGuestLibrary('social_m5', DEMO_STUDENTS[0].studentCode)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.items[0].url).toBe('https://geolab-3d-m5.netlify.app/')
  })

  it('refuses a number that is not in the system, and one that is not digits', async () => {
    expect(await openGuestLibrary('social_m2', '99999')).toEqual({ ok: false, error: 'not_found' })
    expect(await openGuestLibrary('social_m2', 'abc')).toEqual({ ok: false, error: 'bad_number' })
  })

  it('a dropped leading zero is a different number', async () => {
    const code = DEMO_STUDENTS[0].studentCode
    expect(await openGuestLibrary('social_m2', `0${code}`)).toEqual({ ok: false, error: 'not_found' })
  })
})
