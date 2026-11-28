import { withNumerals, type BlockNumbering, type JsonValue, type NumberStyle, type NumeralStyle } from '../core/index.ts'

/**
 * Global Numbering Engine. Numbers are never stored in a document: they are
 * computed from the data every time a file is produced, by named counters
 * that can run through several repeatable blocks (questions spread over
 * table cells or tables), restart in each parent item or each section, or
 * never restart. Works for questions, choices, committees, sub-committees,
 * people and duty lists alike — the engine only sees blocks and counters.
 */

export interface NumberedBlock {
  key: string
  /** enclosing block, or null */
  parent: string | null
  numbering?: BlockNumbering
}

/** one list in the data: the items of `block` inside one parent item */
export interface BlockInstance {
  block: string
  /** e.g. "sections[2].groups[1]" — the parent item this list belongs to ("" at document level) */
  parentPath: string
  count: number
}

/** key of an instance, used to look its numbers up */
export const instanceKey = (block: string, parentPath: string) => `${block}@${parentPath}`

const THAI_LETTERS = [...'กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ']
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'

export function formatNumber(n: number, style: NumberStyle | undefined, numerals: NumeralStyle): string {
  switch (style) {
    case 'thai-letter':
      return THAI_LETTERS[n - 1] ?? withNumerals(String(n), numerals)
    case 'lower-alpha':
    case 'upper-alpha': {
      if (n < 1 || n > 26) return withNumerals(String(n), numerals)
      const ch = String.fromCharCode(96 + n)
      return style === 'upper-alpha' ? ch.toUpperCase() : ch
    }
    default:
      return withNumerals(String(n), numerals)
  }
}

/** reads a number written in a source ("๑๒", "12", "ค", "c") back to its value */
export function parseNumber(text: string, style: NumberStyle | undefined): number | null {
  const t = text.trim().replace(/[.)]$/, '')
  if (style === 'thai-letter') {
    const i = THAI_LETTERS.indexOf(t)
    return i < 0 ? null : i + 1
  }
  if (style === 'lower-alpha' || style === 'upper-alpha') return /^[A-Za-z]$/.test(t) ? t.toLowerCase().charCodeAt(0) - 96 : null
  const digits = t.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
  return /^\d+$/.test(digits) ? Number(digits) : null
}

/** the scope in which a block's counter keeps counting */
function counterScope(block: NumberedBlock, parentPath: string, blocks: NumberedBlock[]): string {
  const restart = block.numbering?.restart ?? 'parent'
  if (restart === 'document') return ''
  if (restart === 'parent') return parentPath
  // an enclosing block: the scope is the item of that block which contains this list
  const segments = parentPath ? parentPath.split('.') : []
  for (let i = segments.length - 1; i >= 0; i--) if (segments[i].startsWith(`${restart}[`)) return segments.slice(0, i + 1).join('.')
  if (!blocks.some((b) => b.key === restart)) throw new Error(`numbering: บล็อก "${block.key}" ตั้งให้เริ่มเลขใหม่ที่ "${restart}" ซึ่งไม่มีอยู่`)
  return parentPath
}

/**
 * Assigns the first number of every list.
 * @returns instanceKey → number of its first item
 */
export function assignStarts(blocks: NumberedBlock[], instances: BlockInstance[]): Map<string, number> {
  const byKey = new Map(blocks.map((b, i) => [b.key, { block: b, declared: i }]))
  const groups = new Map<string, { instance: BlockInstance; order: number; declared: number; seen: number; start: number | undefined }[]>()
  instances.forEach((instance, seen) => {
    const entry = byKey.get(instance.block)
    if (!entry) return
    const counter = entry.block.numbering?.counter ?? entry.block.key
    const key = `${counter}@${counterScope(entry.block, instance.parentPath, blocks)}`
    const list = groups.get(key) ?? []
    // without an explicit order, lists are numbered in the order they occur in the document
    list.push({ instance, order: entry.block.numbering?.order ?? 0, declared: entry.declared, seen, start: entry.block.numbering?.start })
    groups.set(key, list)
  })
  const starts = new Map<string, number>()
  for (const list of groups.values()) {
    list.sort((a, b) => a.order - b.order || a.seen - b.seen)
    let next = list.find((x) => x.start !== undefined)?.start ?? 1
    for (const x of list) {
      starts.set(instanceKey(x.instance.block, x.instance.parentPath), next)
      next += x.instance.count
    }
  }
  return starts
}

/** every list of the data, in the order the blocks are declared (depth first) */
export function collectInstances(
  blocks: (NumberedBlock & { path: string })[],
  data: JsonValue | undefined,
  read: (scope: JsonValue | undefined, relativePath: string) => JsonValue | undefined,
): BlockInstance[] {
  const out: BlockInstance[] = []
  const visit = (parent: (NumberedBlock & { path: string }) | null, scope: JsonValue | undefined, parentPath: string) => {
    for (const child of blocks) {
      if (child.parent !== (parent?.key ?? null)) continue
      const rel = parent ? child.path.slice(`${parent.path}[]`.length + 1) : child.path
      const list = read(scope, rel)
      const items = Array.isArray(list) ? list : []
      out.push({ block: child.key, parentPath, count: items.length })
      items.forEach((item, i) => visit(child, item, `${parentPath}${parentPath ? '.' : ''}${child.key}[${i}]`))
    }
  }
  visit(null, data, '')
  return out
}
