import { isObject, type DataSourceRegistry, type FieldSchema, type JsonObject } from '../core/index.ts'
import type { SchoolInfo } from '../layouts/helpers.ts'
import { applyPerson, personField } from '../ui/people-items.ts'

/**
 * What a new document already knows, read from the Data Source Registry
 * under the signed-in user's rights (ADR-0020 §4): the school's default
 * signer, the school's name for "ส่วนราชการ", the current academic year
 * and semester. Deterministic lookups only — no model, no guessing; a
 * value the registry does not have is simply left empty for the user.
 *
 * Only EMPTY fields are filled, so reusing last year's document or a
 * template's own defaults is never overwritten.
 */

const blank = (v: unknown) => v === undefined || v === null || v === ''

export async function schoolInfo(registry: DataSourceRegistry | undefined): Promise<SchoolInfo & { academicYear?: string | null; semester?: string | null }> {
  const record = (await registry?.get('school')?.search({}).catch(() => []))?.[0]
  if (!record) return { name: null }
  const v = record.value
  const text = (x: unknown) => (blank(x) ? null : String(x))
  return {
    name: text(v.name) ?? record.label, address: text(v.address), affiliation: text(v.affiliation), areaOffice: text(v.areaOffice),
    phone: text(v.phone), email: text(v.email), website: text(v.website), academicYear: text(v.academicYear), semester: text(v.semester),
    logo: text(v.logoUrl),
  }
}

export async function prefillFromRegistry(schema: FieldSchema, data: JsonObject, registry: DataSourceRegistry | undefined, today: string = new Date().toISOString().slice(0, 10)): Promise<JsonObject> {
  if (!registry) return data
  const next: JsonObject = { ...data }
  const school = await schoolInfo(registry)
  let signers: Awaited<ReturnType<NonNullable<ReturnType<DataSourceRegistry['get']>>['search']>> | null = null

  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    const source = child['x-source']
    if (child['x-kind'] === 'year' && blank(next[key]) && school.academicYear && /^\d{4}$/.test(school.academicYear)) {
      next[key] = Number(school.academicYear)
    } else if (source?.key === 'school' && blank(next[key]) && school.name) {
      next[key] = source.select === 'name' || !source.select ? [school.name, school.address].filter(Boolean).join(' ') : (school[source.select as keyof SchoolInfo] ?? school.name)
    } else if (source?.key === 'semester' && blank(next[key]) && school.semester) {
      next[key] = school.semester
    } else if (child.type === 'object' && personField(child)) {
      const nameKey = personField(child) as string
      const current = isObject(next[key]) ? (next[key] as JsonObject) : {}
      // the signer of an order or a letter is the school's default signer until the user picks another
      if (child.properties?.[nameKey]?.['x-source']?.key === 'signers' && blank(current[nameKey])) {
        signers ??= await registry.get('signers')?.search({}).catch(() => []) ?? []
        const first = signers[0]
        if (first) next[key] = applyPerson(child, current, first, today)
      }
    }
  }
  return next
}
