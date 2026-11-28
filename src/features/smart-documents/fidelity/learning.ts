import type { DataBinding, FieldSchema, JsonObject, JsonValue, TemplateVersion } from '../core/index.ts'
import type { StaffSlot } from './adaptation.ts'

/**
 * Template Learning & Reuse — what the user confirmed is written into the
 * TEMPLATE VERSION (database), not remembered by a language model:
 *
 *   field mappings        smart_doc_field_mappings          (already there)
 *   repeatable blocks     template_versions.repeatable_blocks
 *   standard duties, group structure   field_schema … "default"
 *   replacement rules + approved staff slots   template_versions.data_bindings
 *
 * All of these columns exist since migration 0034 — no new migration is
 * needed to store them. Next year the template resolves its bindings from
 * the Data Source Registry again (new director, new head of a learning
 * area) without any AI analysis.
 */

/** how a slot is filled next time */
export type SlotBinding =
  /** whoever holds the signer role then */
  | { source: 'signers'; filter: { role: 'director' | 'deputy_director'; duty?: string }; select: 'person' }
  /** whoever heads that learning area / unit then */
  | { source: 'staff'; filter: { learningArea: string; head: true } | { orgUnit: string; head: true }; select: 'person' }
  /** a specific person the user picked (kept until the user changes it) */
  | { source: 'staff'; id: string; select: 'person' }

export interface LearnedTemplate {
  dataBindings: Record<string, DataBinding | SlotBinding>
  fieldSchema: FieldSchema
  notes: string
}

const key = (path: (string | number)[]) => path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${p}`)).join('').replace(/^\./, '')

/**
 * Builds what to save with a new template version from a document the user
 * has reviewed and confirmed.
 * @param confirmed  slots with the person the user accepted (staffId) — only confirmed ones are learned
 */
export function learnFromConfirmedDocument(
  version: Pick<TemplateVersion, 'fieldSchema' | 'dataBindings'>,
  data: JsonObject,
  confirmed: { slot: StaffSlot; staffId: string; keepPerson?: boolean }[],
  options: { schoolBound?: string[] } = {},
): LearnedTemplate {
  const dataBindings: LearnedTemplate['dataBindings'] = { ...version.dataBindings }
  for (const path of options.schoolBound ?? ['school.name']) dataBindings[path] = { source: 'school', select: path.split('.').pop() ?? 'name' }
  for (const { slot, staffId, keepPerson } of confirmed) {
    const k = key(slot.path)
    if (keepPerson) dataBindings[k] = { source: 'staff', id: staffId, select: 'person' }
    else if (slot.rule === 'director') dataBindings[k] = { source: 'signers', filter: { role: 'director' }, select: 'person' }
    else if (slot.rule === 'deputy_director') dataBindings[k] = { source: 'signers', filter: { role: 'deputy_director' }, select: 'person' }
    else if (slot.rule === 'learning_area_head') dataBindings[k] = { source: 'staff', filter: { learningArea: slot.sourcePosition.replace(/^หัวหน้ากลุ่มสาระ(การเรียนรู้)?\s*/, ''), head: true }, select: 'person' }
    else if (slot.rule === 'unit_head') dataBindings[k] = { source: 'staff', filter: { orgUnit: slot.sourcePosition.replace(/^หัวหน้า/, ''), head: true }, select: 'person' }
    else dataBindings[k] = { source: 'staff', id: staffId, select: 'person' }
  }
  // standard structure: group names, roles and duties become the schema default (people do NOT)
  const groups = (Array.isArray(data.groups) ? data.groups : []).map((g): JsonValue => {
    const group = (g ?? {}) as JsonObject
    return {
      name: group.name ?? '',
      duties: (Array.isArray(group.duties) ? group.duties : []).map((d) => ({ text: ((d ?? {}) as JsonObject).text ?? '' })),
      members: (Array.isArray(group.members) ? group.members : []).map((m) => ({ name: '', position: '', role: ((m ?? {}) as JsonObject).role ?? '' })),
    }
  })
  const fieldSchema: FieldSchema = structuredClone(version.fieldSchema)
  if (fieldSchema.properties?.groups) fieldSchema.properties.groups = { ...fieldSchema.properties.groups, default: groups }
  return { dataBindings, fieldSchema, notes: `เรียนรู้จากเอกสารที่ยืนยันแล้ว: ${groups.length} ฝ่าย, ${confirmed.length} ตำแหน่งที่จับคู่` }
}
