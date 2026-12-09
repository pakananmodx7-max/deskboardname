import { getSupabaseClient } from '@/lib/supabase'

/**
 * Shares one read between the components of a page that ask for the same thing at once (the
 * student dashboard asked for the same classrooms seven times), and keeps it for a few seconds.
 *
 * Cache isolation: every entry is keyed by the signed-in user's id, and the whole store is dropped
 * on any sign-in / sign-out / user change — a second account in the same browser never gets the
 * first one's rows. Nothing is written to storage; it lives in memory only. Failed reads are not
 * kept. Use it only for slow-changing lists (classrooms, subjects); never for anything a student
 * changes themselves (progress, submissions), which must always be read fresh.
 */
const DEFAULT_TTL_MS = 20_000
const store = new Map<string, { at: number; value: Promise<unknown> }>()
let watching = false

function watchAuth(): void {
  if (watching) return
  watching = true
  try {
    getSupabaseClient().auth.onAuthStateChange((event) => {
      if (event !== 'TOKEN_REFRESHED' && event !== 'INITIAL_SESSION') store.clear()
    })
  } catch {
    watching = false
  }
}

export async function shareForSession<T>(name: string, load: () => Promise<T>, ttlMs = DEFAULT_TTL_MS): Promise<T> {
  watchAuth()
  let uid: string | undefined
  try {
    uid = (await getSupabaseClient().auth.getSession()).data.session?.user.id
  } catch {
    uid = undefined
  }
  if (!uid) return load()
  const key = `${uid}:${name}`
  const hit = store.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>
  const value = load()
  store.set(key, { at: Date.now(), value })
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key)
  })
  return value
}

/** For tests and for screens that must re-read (a "ลองอีกครั้ง" retry). */
export function clearSessionShare(): void {
  store.clear()
}
