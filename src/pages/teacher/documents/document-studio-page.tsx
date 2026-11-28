import { useMemo } from 'react'

import { createDocumentApi } from '@/features/smart-documents/api/document-api'
import { createSupabaseStore } from '@/features/smart-documents/api/supabase-store'
import { createDemoStore } from '@/features/smart-documents/demo/demo-store'
import { DocumentStudio } from '@/features/smart-documents/ui/document-studio'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * /teacher/documents/studio — registered only when VITE_ENABLE_SMART_DOCUMENTS
 * is on (src/app/router.tsx) and loaded lazily, so the main bundle and the
 * existing Document Center are unchanged when it is off.
 * Demo Mode (every Vercel Preview) uses the in-memory demo store.
 */
export default function DocumentStudioPage() {
  const demo = dataMode === 'demo' || !supabase
  const api = useMemo(() => createDocumentApi(demo || !supabase ? createDemoStore() : createSupabaseStore(supabase)), [demo])
  return <DocumentStudio api={api} demo={demo} />
}
