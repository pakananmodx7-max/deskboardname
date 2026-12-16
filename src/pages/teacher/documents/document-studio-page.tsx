import { useCallback, useMemo } from 'react'

import { getStudioServices } from '@/features/smart-documents/studio-services'
import { DocumentStudio } from '@/features/smart-documents/ui/document-studio'
import { useAuth } from '@/lib/auth-context'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * /teacher/documents/studio — registered only when VITE_ENABLE_SMART_DOCUMENTS
 * is on (src/app/router.tsx) and loaded lazily. Demo Mode (every Vercel
 * Preview) uses in-memory demo stores; real mode uses migrations 0034/0035.
 * Template Engine, the staff picker and Hermes read system data through ONE
 * Data Source Registry under the user's permissions (studio-services.ts).
 */
export default function DocumentStudioPage() {
  const demo = dataMode === 'demo' || !supabase
  const { user } = useAuth()
  const { api, registry, directory } = useMemo(() => getStudioServices(demo ? null : supabase), [demo])
  // the Rendering Service identifies the caller by this session token; Demo Mode has none
  const renderToken = useCallback(async () => (supabase ? ((await supabase.auth.getSession()).data.session?.access_token ?? null) : null), [])
  return <DocumentStudio api={api} demo={demo} registry={registry} renderToken={renderToken} directory={directory} currentUserId={demo ? null : user?.id ?? null} />
}
