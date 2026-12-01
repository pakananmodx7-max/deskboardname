import { prefillFromRegistry } from '../binding/prefill.ts'
import { emptyDataFor, type JsonObject, type SmartDocument } from '../core/index.ts'
import type { StudioServices } from '../studio-services.ts'
import { docxRows, mapOrder, type DirectoryPerson, type OrderMapping } from './auto-map.ts'

/**
 * Smart mode for a committee order: a Word file (just chosen, or an original already stored) is read
 * into a document of the built-in order template, under the teacher's own rights. The original is
 * only read — never changed. Nothing is created until the teacher has seen the reading result.
 */

const text = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim())

/** the active people of the school's staff directory, through the Studio's own Data Source Registry */
export async function directoryPeople(services: StudioServices): Promise<DirectoryPerson[]> {
  const records = (await services.registry.get('staff')?.search({ filters: { status: 'active' }, limit: 1000 })) ?? []
  return records
    .map((r) => {
      const v = r.value
      const civil = text(v.civilGrade)
      return {
        staffId: text(v.staffId) || r.id, name: text(v.name) || r.label, prefix: text(v.prefix), firstName: text(v.firstName), lastName: text(v.lastName), position: text(v.position),
        grade: civil ? `คศ.${civil.replace(/^คศ\.?/, '')}` : '', standing: text(v.academicStanding), unit: text(v.primaryUnit), learningArea: text(v.learningArea),
      }
    })
    .filter((p) => p.firstName && p.lastName)
}

export async function readOrder(services: StudioServices, bytes: Uint8Array, asOf: string = new Date().toISOString().slice(0, 10)): Promise<OrderMapping> {
  const [rows, people, school] = await Promise.all([docxRows(bytes), directoryPeople(services), services.registry.get('school')?.search({}) ?? Promise.resolve([])])
  return mapOrder(rows, people, { asOf, schoolName: text(school?.[0]?.value.name) || null })
}

/** A new draft of the built-in order template holding what was read. The school's own data fills what the file did not give. */
export async function createSmartOrder(services: StudioServices, mapping: OrderMapping): Promise<SmartDocument> {
  const { api, registry } = services
  const template = (await api.listTemplates()).find((t) => t.categoryKey === 'official_order' && t.visibility === 'system')
  const version = template ? await api.latestVerifiedVersion(template.id) : null
  if (!version) throw new Error('ยังไม่มีแม่แบบคำสั่งแต่งตั้งของระบบที่ใช้งานได้')
  const base: JsonObject = await prefillFromRegistry(version.fieldSchema, emptyDataFor(version.fieldSchema), registry)
  // what the file says wins over defaults; a signer who is not in the directory is not carried over (see the review list)
  return api.createDocument({ templateVersionId: version.id, title: mapping.title, data: { ...base, ...mapping.data } })
}
