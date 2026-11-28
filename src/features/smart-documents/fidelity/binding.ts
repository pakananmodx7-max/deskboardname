import { formatValue, getAt, withNumerals, type FieldMapping, type JsonObject, type JsonValue, type NumeralStyle, type TemplateVersion } from '../core/index.ts'
import type { DocxManifest, RenderItem } from './docx/fill.ts'

/**
 * Binding: document data (the JSON the Manual Editor and Hermes change
 * through Document Commands) + a template version's mappings → what the
 * fill engine needs. Nothing here knows about a document type: an order, an
 * exam and a worksheet differ only in their mappings and blocks.
 *
 * Mapping conventions (stored in smart_doc_field_mappings):
 *   field_key  "subject" · "groups[].name" · "groups[].members[].name"
 *              "groups[].members[]" = the item itself (for numbering formatters)
 *   formatter  any formatter of core/numerals.ts, or
 *              "seq"      1, 2, 3 …            (position in its list)
 *              "seq-path" 2.1, 2.2 …           (position including parent lists)
 *   locator    { "name": "<bookmark>" } | { "tag": "<content control tag>" }
 *              optional: "numerals": "thai" | "arabic", "whenEmpty": "remove-paragraph"
 * Item numbers are always computed, never stored — numbering cannot go
 * wrong when people are added, removed or moved.
 */

interface BlockDef { key: string; path: string; parent: string | null }

const itemPath = (blockPath: string) => `${blockPath}[]`

function blockDefs(version: Pick<TemplateVersion, 'repeatableBlocks'>): BlockDef[] {
  const sorted = [...version.repeatableBlocks].sort((a, b) => a.path.length - b.path.length)
  return sorted.map((b) => {
    const parent = sorted.filter((p) => p !== b && b.path.startsWith(`${itemPath(p.path)}.`)).pop()
    return { key: b.key, path: b.path, parent: parent?.key ?? null }
  })
}

function ownerBlock(fieldKey: string, blocks: BlockDef[]): BlockDef | null {
  let best: BlockDef | null = null
  for (const b of blocks) {
    const prefix = itemPath(b.path)
    if ((fieldKey === prefix || fieldKey.startsWith(`${prefix}.`)) && (!best || b.path.length > best.path.length)) best = b
  }
  return best
}

export function manifestFor(version: Pick<TemplateVersion, 'repeatableBlocks' | 'mappings'>): DocxManifest {
  const blocks = blockDefs(version)
  return {
    blocks: version.repeatableBlocks.map((b) => {
      const anchor = (b.anchor ?? {}) as { name?: string; tag?: string; unit?: 'paragraph' | 'row' }
      return { key: b.key, parent: blocks.find((d) => d.key === b.key)?.parent ?? null, bookmark: anchor.name, tag: anchor.tag, unit: anchor.unit ?? 'paragraph' }
    }),
    fields: version.mappings
      .filter((m) => m.targetKind === 'docx_bookmark' || m.targetKind === 'docx_content_control')
      .map((m) => {
        const locator = m.locator as { name?: string; tag?: string; whenEmpty?: 'keep' | 'remove-paragraph' }
        return { key: m.id, block: ownerBlock(m.fieldKey, blocks)?.key ?? null, bookmark: locator.name, tag: locator.tag, whenEmpty: locator.whenEmpty }
      }),
  }
}

function render(mapping: FieldMapping, value: JsonValue | undefined, seq: number[], style: NumeralStyle): string {
  const numerals = ((mapping.locator as { numerals?: NumeralStyle }).numerals ?? style) as NumeralStyle
  if (mapping.formatter === 'seq') return withNumerals(String(seq[seq.length - 1] ?? ''), numerals)
  if (mapping.formatter === 'seq-path') return withNumerals(seq.join('.'), numerals)
  return formatValue(value, mapping.formatter, numerals)
}

export function renderDataFor(version: Pick<TemplateVersion, 'repeatableBlocks' | 'mappings'>, data: JsonObject, style: NumeralStyle): RenderItem {
  const blocks = blockDefs(version)
  const build = (block: BlockDef | null, scope: JsonValue | undefined, seq: number[]): RenderItem => {
    const prefix = block ? itemPath(block.path) : ''
    const item: RenderItem = { fields: {}, blocks: {} }
    for (const m of version.mappings) {
      if ((ownerBlock(m.fieldKey, blocks)?.key ?? null) !== (block?.key ?? null)) continue
      const rel = m.fieldKey === prefix ? '' : block ? m.fieldKey.slice(prefix.length + 1) : m.fieldKey
      const value = rel === '' ? scope : getAt(scope, rel.split('.'))
      item.fields[m.id] = render(m, value, seq, style)
    }
    for (const child of blocks) {
      if (child.parent !== (block?.key ?? null)) continue
      const rel = block ? child.path.slice(prefix.length + 1) : child.path
      const list = getAt(scope, rel.split('.'))
      item.blocks![child.key] = Array.isArray(list) ? list.map((entry, i) => build(child, entry, [...seq, i + 1])) : []
    }
    return item
  }
  return build(null, data, [])
}
