import type { JsonValue } from '../core/index.ts'

/**
 * Text that can be written into a Word file.
 *
 * XML 1.0 — and so every part of a .docx — cannot hold the C0 control
 * characters other than tab, line feed and carriage return, nor U+FFFE /
 * U+FFFF, nor half of a surrogate pair. One of them anywhere in a document
 * makes Microsoft Word refuse the whole file ("unreadable content"). They
 * arrive with text copied from PDFs and other programs: a form feed between
 * pages, a vertical tab for a line break, a stray U+0001.
 *
 * A vertical tab or a form feed separated words, so it becomes a space; the
 * others carry nothing visible and are removed.
 */

// eslint-disable-next-line no-control-regex
const INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

export const xmlSafeText = (text: string): string => text.replace(INVALID, (c) => (c === '\u000B' || c === '\u000C' ? ' ' : ''))

/** the same for every string inside a document's data */
export function xmlSafeData<T extends JsonValue>(value: T): T {
  if (typeof value === 'string') return xmlSafeText(value) as T
  if (Array.isArray(value)) return value.map((v) => xmlSafeData(v)) as T
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, xmlSafeData(v as JsonValue)])) as T
  return value
}
