import type { DataPath, DocumentStatus, RenderStrategy } from '../core/index.ts'

/**
 * Document Editor Adapter (Phase 4.3, ADR-0022).
 *
 * The workspace talks to "an editor" through this contract, so the editor
 * can be replaced without touching the Document Engine, the Smart Form or
 * the Field Mapping:
 *
 *   lightweight   built in — edits the text of mapped fields on the page and
 *                 the page format, through Document Commands. No server.
 *   onlyoffice    NOT INSTALLED. Reserved for a Document Server, should full
 *                 Word-like editing of arbitrary files ever be needed. The
 *                 findings of the 2026-11 proof of concept are in
 *                 docs/smart-documents/phase4_3/EDITOR_ARCHITECTURE_AUDIT.md.
 *
 * Nothing here calls a network service.
 */

export type EditorKey = 'lightweight' | 'onlyoffice'

export interface EditorCapabilities {
  /** edit text bound to a field of the form */
  mappedText: boolean
  /** edit any text of the file, bound or not */
  freeText: boolean
  characterFormat: boolean
  paragraphFormat: boolean
  pageSetup: boolean
  /** insert / restructure tables and pictures */
  tablesAndImages: boolean
  /** edit a file imported from Word in place */
  importedFiles: boolean
  spreadsheets: boolean
  /** needs a server the school has to run */
  needsServer: boolean
}

export interface EditorAdapter {
  key: EditorKey
  label: string
  status: 'built-in' | 'not-installed'
  capabilities: EditorCapabilities
}

export const EDITOR_ADAPTERS: Record<EditorKey, EditorAdapter> = {
  lightweight: {
    key: 'lightweight', label: 'ตัวแก้ไขในระบบ (Lightweight)', status: 'built-in',
    capabilities: { mappedText: true, freeText: false, characterFormat: true, paragraphFormat: true, pageSetup: true, tablesAndImages: false, importedFiles: false, spreadsheets: false, needsServer: false },
  },
  onlyoffice: {
    key: 'onlyoffice', label: 'ONLYOFFICE Docs (ยังไม่ติดตั้ง)', status: 'not-installed',
    capabilities: { mappedText: true, freeText: true, characterFormat: true, paragraphFormat: true, pageSetup: true, tablesAndImages: true, importedFiles: true, spreadsheets: true, needsServer: true },
  },
}

export const activeEditor = (): EditorAdapter => EDITOR_ADAPTERS.lightweight

/** why a document cannot be edited on the page, or null when it can */
export type EditBlock = 'final' | 'cancelled' | 'imported-file' | 'no-layout'

export function editBlockOf(status: DocumentStatus, renderStrategy: RenderStrategy, hasLayout: boolean): EditBlock | null {
  if (status === 'cancelled') return 'cancelled'
  if (status !== 'draft') return 'final'
  if (renderStrategy === 'docx-patch') return 'imported-file'
  return hasLayout ? null : 'no-layout'
}

export const EDIT_BLOCK_MESSAGE: Record<EditBlock, string> = {
  final: 'เอกสารนี้ออกเป็นฉบับจริงแล้ว จึงแก้ไขโดยตรงไม่ได้ — สร้างฉบับร่างใหม่จากเอกสารนี้เพื่อแก้ไข',
  cancelled: 'เอกสารนี้ถูกยกเลิกแล้ว จึงแก้ไขไม่ได้',
  'imported-file': 'แม่แบบนี้นำเข้าจากไฟล์ Word: ระบบไม่แก้ไฟล์ต้นฉบับบนหน้าจอเพื่อไม่ให้รูปแบบเดิมเสียหาย — แก้ข้อมูลผ่านแบบฟอร์ม หรือส่งออก Word ไปแก้ต่อใน Microsoft Word',
  'no-layout': 'แม่แบบนี้ยังไม่มีรูปแบบหน้ากระดาษของตนเอง จึงแก้บนหน้ากระดาษไม่ได้ — แก้ข้อมูลผ่านแบบฟอร์ม',
}

/**
 * What the editor hands to Hermes (Phase 6) when the user selects text.
 * Hermes answers with a Change Set — the user accepts or rejects it; an
 * agent never writes into the document by itself.
 */
export interface EditorSelectionContext {
  documentId: string
  /** revision the selection was made on: a proposal for an older revision is a conflict */
  revision: number
  /** selected text, as shown on the page */
  text: string
  /** the mapped field the selection is in, or null for fixed wording of the template */
  field: DataPath | null
  fieldLabel: string | null
  /** full text of that field (for "rewrite this paragraph") */
  fieldText: string | null
}

/** requests the Hermes panel will be able to send in Phase 6; listed so the UI and the contract agree now */
export const HERMES_EDIT_INTENTS = [
  { key: 'rewrite', label: 'เกลาข้อความที่เลือก' },
  { key: 'formal', label: 'ปรับเป็นภาษาราชการ' },
  { key: 'shorten', label: 'ทำให้กระชับ' },
  { key: 'fill', label: 'ร่างข้อความในตำแหน่งนี้' },
  { key: 'check', label: 'ตรวจเอกสารทั้งฉบับ' },
] as const
