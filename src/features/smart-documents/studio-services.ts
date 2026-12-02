import { createAppDataSources } from './api/app-data-sources'
import { expandCommands } from './agent/expand-intents'
import { createDocumentApi, type DocumentApiOptions } from './api/document-api'
import type { DataSourceRegistry } from './core/data-sources'
import { createSupabaseStore } from './api/supabase-store'
import { createDemoStore } from './demo/demo-store'
import { getDemoDirectoryStore } from './directory/demo-directory'
import { createSupabaseDirectoryStore } from './directory/supabase-directory-store'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { DirectoryStore } from './directory/directory-store'

/**
 * The Studio's document API and its ONE Data Source Registry, under the
 * signed-in user's rights. Used by the Studio page and by the assistant when
 * it finishes a draft the teacher just approved — the same code, so a draft
 * made through เมนเนม is filled exactly like one made by hand.
 */

/** proposals that carry a prebuilt intent are compiled by the same builders the screens use, with the school's own staff directory */
const intentOptions = (registry: DataSourceRegistry): DocumentApiOptions => ({
  expand: (commands, loaded) =>
    expandCommands(commands, loaded.document.data, loaded.version.fieldSchema, {
      staff: registry.get('staff'),
      asOf: typeof loaded.document.data.issueDate === 'string' && loaded.document.data.issueDate ? loaded.document.data.issueDate : new Date().toISOString().slice(0, 10),
    }),
})

export type StudioApi = ReturnType<typeof createDocumentApi>
export interface StudioServices { api: StudioApi; registry: DataSourceRegistry; directory?: DirectoryStore }

export function createStudioServices(client: SupabaseClient | null): StudioServices {
  if (!client) {
    const directory = getDemoDirectoryStore()
    const registry = createAppDataSources('demo', { directory })
    return { api: createDocumentApi(createDemoStore(), intentOptions(registry)), registry, directory }
  }
  const directory = createSupabaseDirectoryStore(client)
  const registry = createAppDataSources('supabase', {
    directory,
    profile: async () => {
      const { data } = await client.auth.getUser()
      if (!data.user) return null
      const { data: p } = await client.from('profiles').select('id, display_name, email').eq('id', data.user.id).maybeSingle()
      return p ? { id: p.id as string, displayName: p.display_name as string | null, email: p.email as string | null } : null
    },
  })
  return { api: createDocumentApi(createSupabaseStore(client), intentOptions(registry)), registry, directory }
}

/**
 * The ONE set of services of a page load, shared by the Studio page and the assistant's chat panel:
 * a proposal accepted in the chat goes through the same API object (and, in the demo build, the
 * same in-memory store) as one accepted in the Studio.
 */
const shared = new Map<SupabaseClient | null, StudioServices>()
export function getStudioServices(client: SupabaseClient | null): StudioServices {
  let services = shared.get(client)
  if (!services) {
    services = createStudioServices(client)
    shared.set(client, services)
  }
  return services
}
