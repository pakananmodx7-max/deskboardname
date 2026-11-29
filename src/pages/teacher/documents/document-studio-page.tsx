import { useCallback, useMemo } from 'react'

import { createAppDataSources } from '@/features/smart-documents/api/app-data-sources'
import { createDocumentApi } from '@/features/smart-documents/api/document-api'
import { createSupabaseStore } from '@/features/smart-documents/api/supabase-store'
import { createDemoStore } from '@/features/smart-documents/demo/demo-store'
import { getDemoDirectoryStore } from '@/features/smart-documents/directory/demo-directory'
import { createSupabaseDirectoryStore } from '@/features/smart-documents/directory/supabase-directory-store'
import { DocumentStudio } from '@/features/smart-documents/ui/document-studio'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * /teacher/documents/studio — registered only when VITE_ENABLE_SMART_DOCUMENTS
 * is on (src/app/router.tsx) and loaded lazily. Demo Mode (every Vercel
 * Preview) uses in-memory demo stores; real mode uses migrations 0034/0035.
 * Template Engine, the staff picker and (later) Hermes read system data
 * through ONE Data Source Registry under the user's permissions.
 */
export default function DocumentStudioPage() {
  const demo = dataMode === 'demo' || !supabase
  const { api, registry } = useMemo(() => {
    if (demo || !supabase) {
      return { api: createDocumentApi(createDemoStore()), registry: createAppDataSources('demo', { directory: getDemoDirectoryStore() }) }
    }
    const client = supabase
    return {
      api: createDocumentApi(createSupabaseStore(client)),
      registry: createAppDataSources('supabase', {
        directory: createSupabaseDirectoryStore(client),
        profile: async () => {
          const { data } = await client.auth.getUser()
          if (!data.user) return null
          const { data: p } = await client.from('profiles').select('id, display_name, email').eq('id', data.user.id).maybeSingle()
          return p ? { id: p.id as string, displayName: p.display_name as string | null, email: p.email as string | null } : null
        },
      }),
    }
  }, [demo])
  // the Rendering Service identifies the caller by this session token; Demo Mode has none
  const renderToken = useCallback(async () => (supabase ? ((await supabase.auth.getSession()).data.session?.access_token ?? null) : null), [])
  return <DocumentStudio api={api} demo={demo} registry={registry} renderToken={renderToken} />
}
