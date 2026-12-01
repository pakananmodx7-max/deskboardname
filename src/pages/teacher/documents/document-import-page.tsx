import { useEffect, useMemo, useState } from 'react'

import { getStudioServices } from '@/features/smart-documents/studio-services'
import { TemplateImport } from '@/features/smart-documents/ui/template-import'
import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * /teacher/documents/import — registered only when VITE_ENABLE_SMART_DOCUMENTS
 * is on (src/app/router.tsx) and loaded lazily, so the fidelity engine
 * (zip + PDF readers) never enters the main bundle.
 *
 * The engine itself is imported lazily again inside the callbacks: a
 * teacher who only opens the page downloads nothing extra until they
 * actually choose a file.
 */
export default function DocumentImportPage() {
  const demo = dataMode === 'demo' || !supabase
  // the same services as the Studio (one instance per page load): what is imported here is listed there at once
  const services = useMemo(() => getStudioServices(demo || !supabase ? null : supabase), [demo])
  const api = services.api
  const [categories, setCategories] = useState<{ key: string; name: string }[]>([])
  useEffect(() => {
    let alive = true
    api.listCategories().then(
      (list) => {
        if (alive) setCategories(list.map((c) => ({ key: c.key, name: c.name })))
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [api])

  const bytesOf = async (file: File) => new Uint8Array(await file.arrayBuffer())

  return (
    <TemplateImport
      categories={categories}
      backHref="/teacher/documents/studio"
      analyze={async (file) => {
        const [{ analyzeImport }, { installedFonts }] = await Promise.all([
          import('@/features/smart-documents/fidelity/analyze-import'),
          import('@/features/smart-documents/fidelity/fonts/installed'),
        ])
        const bytes = await bytesOf(file)
        // two passes: the first reads which fonts the file names, the second
        // asks the browser about exactly those (and the school standard)
        const first = await analyzeImport({ name: file.name, bytes, mime: file.type }, [])
        return analyzeImport({ name: file.name, bytes, mime: file.type }, await installedFonts(first.fonts))
      }}
      applyOptions={async (file, options) => {
        const { applyOptions } = await import('@/features/smart-documents/fidelity/analyze-import')
        return (await applyOptions(await bytesOf(file), options)).summary
      }}
      readOrder={async (file) => {
        if (!/\.docx$/i.test(file.name)) return null
        const { readOrder } = await import('@/features/smart-documents/import/smart-order')
        return readOrder(services, await bytesOf(file))
      }}
      createSmart={async (mapping) => {
        const { createSmartOrder } = await import('@/features/smart-documents/import/smart-order')
        return (await createSmartOrder(services, mapping)).id
      }}
      save={async (file, input) => {
        const [{ saveImportedTemplate }, { analyzeImport }, { installedFonts }] = await Promise.all([
          import('@/features/smart-documents/import/save-template'),
          import('@/features/smart-documents/fidelity/analyze-import'),
          import('@/features/smart-documents/fidelity/fonts/installed'),
        ])
        const bytes = await bytesOf(file)
        const probe = await analyzeImport({ name: file.name, bytes, mime: file.type }, [])
        const analysis = await analyzeImport({ name: file.name, bytes, mime: file.type }, await installedFonts(probe.fonts))
        const saved = await saveImportedTemplate(api, { file, bytes, analysis, ...input })
        return saved.name
      }}
    />
  )
}
