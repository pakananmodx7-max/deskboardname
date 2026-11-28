import { useMemo } from 'react'

import { getDemoDirectoryStore } from '@/features/smart-documents/directory/demo-directory'
import { createSupabaseDirectoryStore } from '@/features/smart-documents/directory/supabase-directory-store'
import { DirectoryWorkspace } from '@/features/smart-documents/directory/ui/directory-workspace'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * /teacher/documents/directory — Staff Directory, organization structure,
 * school profile, Excel import. Same flag and lazy loading as the Studio.
 * Demo Mode uses fictional staff that never reach any database.
 */
export default function DocumentDirectoryPage() {
  const demo = dataMode === 'demo' || !supabase
  const store = useMemo(() => (demo || !supabase ? getDemoDirectoryStore() : createSupabaseDirectoryStore(supabase)), [demo])
  return <DirectoryWorkspace store={store} demo={demo} />
}
