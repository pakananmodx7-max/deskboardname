/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
  /** Public, HTTP-referrer-restricted Google API key for the Drive
   * Picker widget only (Google Drive API Integration) — never a secret,
   * safe to ship in the client bundle. See google-picker.ts. */
  readonly VITE_GOOGLE_API_KEY?: string
  /** The Google Cloud project's numeric project number (NOT the project
   * ID, OAuth client ID, or API key) — required by Google Picker's
   * setAppId() since Google added this requirement for Picker sessions
   * using the drive.file scope. Not a secret; safe to ship in the
   * client bundle. See google-picker.ts. */
  readonly VITE_GOOGLE_APP_ID?: string
  /** "true" re-enables public teacher self-registration in the UI
   * (default off). The database flag must also be on — see
   * src/lib/feature-flags.ts. */
  readonly VITE_ENABLE_TEACHER_REGISTRATION?: string
  /** "true" turns on the Universal Smart Document Studio (default off).
   * See src/lib/feature-flags.ts. */
  readonly VITE_ENABLE_SMART_DOCUMENTS?: string
  /** Rendering Service (DOCX → PDF) base URL; unset = DOCX download only */
  readonly VITE_RENDER_SERVICE_URL?: string
  /** Which deployment this build is ("preview" shows the PREVIEW banner).
   * Unset in Production. See src/lib/app-environment.ts. */
  readonly VITE_APP_ENV?: string
  /** Filled in by Vercel for Vite projects (production | preview |
   * development) when system environment variables are exposed. */
  readonly VITE_VERCEL_ENV?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
