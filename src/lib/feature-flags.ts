/**
 * Build-time feature flags, read from VITE_ environment variables like
 * the rest of the app's configuration (see .env.example).
 *
 * A flag here controls only what the browser shows and attempts. Anything
 * with a security meaning is ALSO enforced in the database. The UI flag
 * is a convenience; the server-side flag is the real gate.
 */

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on'])
const FALSE_VALUES = new Set(['false', '0', 'no', 'off'])

/** Lenient boolean parsing for env values; anything unrecognised (or
 * unset) falls back to `fallback`. */
export function parseBooleanFlag(raw: string | boolean | undefined | null, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw
  const value = raw?.trim().toLowerCase()
  if (value && TRUE_VALUES.has(value)) return true
  if (value && FALSE_VALUES.has(value)) return false
  return fallback
}

/**
 * Public teacher self-registration (/signup). Temporarily OFF by default.
 *
 * Set VITE_ENABLE_TEACHER_REGISTRATION=true (and rebuild/redeploy) to show
 * the teacher sign-up page and link again. The database enforces the same
 * rule independently: public.app_settings key 'enable_teacher_registration'
 * (supabase/migrations/0028_teacher_registration_flag.sql), checked by the
 * handle_new_user trigger. Both must be true for teachers to self-register.
 * Student registration (/student/signup) is not affected by either flag.
 */
export const ENABLE_TEACHER_REGISTRATION: boolean = parseBooleanFlag(import.meta.env.VITE_ENABLE_TEACHER_REGISTRATION, false)

export const TEACHER_REGISTRATION_DISABLED_MESSAGE = 'ปิดรับสมัครบัญชีครูชั่วคราว กรุณาติดต่อผู้ดูแลระบบ'

/** Thrown by signUp() for a teacher sign-up while registration is closed;
 * its (Thai) message is shown to the user as is (see errors.ts). */
export class TeacherRegistrationDisabledError extends Error {
  constructor() {
    super(TEACHER_REGISTRATION_DISABLED_MESSAGE)
    this.name = 'TeacherRegistrationDisabledError'
  }
}

/**
 * Universal Smart Document Studio (docs/SMART_DOCUMENT_BUILDER_PLAN.md).
 * OFF by default. When off, the Document Studio route is not registered
 * and the Document Center shows no entry point, so the app is exactly
 * as before.
 *
 * **Default:** on in a DEMO build (no Supabase env vars — every Vercel
 * Preview, and local dev without a project), off as soon as Supabase is
 * configured. A demo build has no Supabase client at all: the Studio reads
 * in-memory demo stores, so trying it cannot touch the database and does
 * not need the database flag. A real-mode build (Production) therefore
 * keeps the module hidden until the owner sets the variable explicitly,
 * and scripts/check-deploy-env.mjs still refuses a Vercel Production build
 * with VITE_ENABLE_SMART_DOCUMENTS=true until Phase 8.
 *
 * VITE_ENABLE_SMART_DOCUMENTS always wins when it is set: `false` hides the
 * module even in a demo build.
 *
 * The database has its own, independent flag (smart_doc_settings 'enabled',
 * default false — migration 0034; it does not use app_settings, which
 * Production lacks): with it off every smart_doc_ table and RPC is closed,
 * whatever this build-time flag says.
 */
export function resolveSmartDocumentsFlag(raw: string | boolean | undefined | null, supabaseConfigured: boolean): boolean {
  return parseBooleanFlag(raw, !supabaseConfigured)
}

/** Same rule as isSupabaseConfigured in lib/supabase.ts, read here without
 * importing that module (which creates the client on import). */
const supabaseConfigured = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)

export const ENABLE_SMART_DOCUMENTS: boolean = resolveSmartDocumentsFlag(import.meta.env.VITE_ENABLE_SMART_DOCUMENTS, supabaseConfigured)
