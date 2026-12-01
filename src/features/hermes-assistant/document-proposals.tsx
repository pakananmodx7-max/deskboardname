import { Check, ChevronDown, ChevronUp, FileText, Loader2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { CombinedProposals } from '@/features/smart-documents/agent/proposal-view'
import { dataMode } from '@/lib/data-mode'
import { ENABLE_SMART_DOCUMENTS } from '@/lib/feature-flags'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

import { APPLIED_EVENT, JOB_DONE_EVENT } from './assistant-controller'

/**
 * Proposals on the document that is open, shown in the chat — the ONE place the teacher talks with
 * เมนเนม. They are rows of the database (pending Change Sets), not chat messages: they are still
 * here after the panel is closed, the page is reloaded or the document is opened another day.
 *
 * Accepting uses the Studio's own API object (studio-services.ts): the proposal is applied to the
 * document as it is now, written as the teacher's revision linked to the proposal, and refused by
 * the database when the document is no longer a draft or not the teacher's. Nothing is written
 * from here in any other way. The Studio hears DOCUMENT_CHANGED_EVENT and shows the new revision.
 */

/** a document was changed outside the Studio's own controls (a proposal accepted or rejected in the chat) */
export const DOCUMENT_CHANGED_EVENT = 'classn:document-changed'
/** the Studio asks the assistant panel to open (e.g. "proposals are waiting") */
export const OPEN_ASSISTANT_EVENT = 'classn:hermes-open'

/** show the stored document / the proposals' preview on the page (the Studio listens; the chat card has the button) */
export const PREVIEW_MODE_EVENT = 'classn:proposal-preview-mode'

const services = async () => {
  const [{ getStudioServices }, view] = await Promise.all([import('@/features/smart-documents/studio-services'), import('@/features/smart-documents/agent/proposal-view')])
  return { api: getStudioServices(dataMode === 'demo' || !supabase ? null : supabase).api, loadCombined: view.loadCombined, acceptCombined: view.acceptCombined, acceptMessage: view.acceptMessage }
}

export interface DocumentProposals {
  /** every pending proposal of the open document as one preview; null = none */
  combined: CombinedProposals | null
  busy: boolean
  message: { tone: 'ok' | 'error'; text: string } | null
  /** accept what the preview shows (applicable proposals in order; superseded ones are closed) */
  acceptAll(): Promise<void>
  /** reject one proposal, or all of them when no id is given */
  reject(id?: string): Promise<void>
}

export function useDocumentProposals(documentId: string | undefined): DocumentProposals {
  const [state, setState] = useState<{ documentId: string; combined: CombinedProposals } | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<DocumentProposals['message']>(null)
  const current = useRef(documentId)

  const read = useCallback(async () => {
    const id = current.current
    if (!ENABLE_SMART_DOCUMENTS || !id) return
    try {
      const { api, loadCombined } = await services()
      const combined = await loadCombined(api, id)
      if (current.current === id) setState({ documentId: id, combined })
    } catch {
      // a document the teacher cannot read, or no connection: no card
      if (current.current === id) setState(null)
    }
  }, [])

  useEffect(() => {
    current.current = documentId
    void read()
    if (!documentId) return
    const again = () => void read()
    const events = [JOB_DONE_EVENT, APPLIED_EVENT, DOCUMENT_CHANGED_EVENT]
    events.forEach((e) => window.addEventListener(e, again))
    return () => events.forEach((e) => window.removeEventListener(e, again))
  }, [documentId, read])

  const shown = state && state.documentId === documentId && state.combined.items.length > 0 ? state.combined : null

  const run = async (work: (s: Awaited<ReturnType<typeof services>>) => Promise<string | { tone: 'ok' | 'error'; text: string }>) => {
    if (!shown) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await work(await services())
      setMessage(typeof result === 'string' ? { tone: 'ok', text: result } : result)
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || 'ทำรายการไม่สำเร็จ' })
    } finally {
      setBusy(false)
      window.dispatchEvent(new CustomEvent(DOCUMENT_CHANGED_EVENT, { detail: { documentId } }))
    }
  }

  return {
    combined: shown,
    busy,
    message,
    acceptAll: () =>
      run(async ({ api, loadCombined, acceptCombined, acceptMessage }) => {
        // what is accepted is what the document holds NOW plus the proposals — read again, never a stale preview
        const fresh = await loadCombined(api, documentId!)
        // the message says exactly what was applied, what failed and what was not attempted
        return acceptMessage(await acceptCombined(api, fresh))
      }),
    reject: (id) =>
      run(async ({ api }) => {
        const targets = shown!.items.filter((i) => !id || i.id === id)
        const failed: string[] = []
        for (const item of targets) {
          try {
            await api.rejectChangeSet(item.id)
          } catch {
            failed.push(item.summary)
          }
        }
        const done = targets.length - failed.length
        if (failed.length) return { tone: 'error' as const, text: `ปฏิเสธแล้ว ${done} รายการ · ยังปฏิเสธไม่สำเร็จ ${failed.length} รายการ: ${failed.map((f) => `“${f}”`).join(', ')} — เอกสารไม่เปลี่ยน` }
        return done > 1 ? `ปฏิเสธข้อเสนอ ${done} รายการแล้ว เอกสารไม่เปลี่ยน` : 'ปฏิเสธข้อเสนอแล้ว เอกสารไม่เปลี่ยน'
      }),
  }
}

const MARK = { added: '＋', removed: '−', changed: '～' } as const
const STATE_NOTE = { applies: '', superseded: 'ถูกแทนที่โดยข้อเสนอที่ใหม่กว่า — จะไม่ถูกนำไปใช้', error: 'ใช้กับเอกสารฉบับปัจจุบันไม่ได้' } as const

/**
 * ONE card for the open document: every pending proposal, what they change together, and the three
 * decisions — accept, reject, look at the stored document. The page in the Studio shows the same
 * preview with the changes marked; nothing is saved until "ยอมรับ".
 */
export function DocumentProposalCard({ proposals }: { proposals: DocumentProposals }) {
  const [open, setOpen] = useState(false)
  const [original, setOriginal] = useState(false)
  useEffect(() => {
    const mode = (event: Event) => setOriginal(Boolean((event as CustomEvent<{ original?: boolean }>).detail?.original))
    window.addEventListener(PREVIEW_MODE_EVENT, mode)
    return () => window.removeEventListener(PREVIEW_MODE_EVENT, mode)
  }, [])
  const combined = proposals.combined
  if (!combined) return null
  const applicable = combined.items.filter((i) => i.state === 'applies').length
  const several = combined.items.length > 1
  const toggleOriginal = () => {
    const next = !original
    window.dispatchEvent(new CustomEvent(PREVIEW_MODE_EVENT, { detail: { original: next } }))
  }
  return (
    <article className="rounded-2xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="hermes-doc-proposal">
      <div className="flex flex-wrap items-center gap-1.5">
        <FileText className="size-4 text-primary" aria-hidden />
        <span className="text-xs font-semibold">ข้อเสนอแก้ไขเอกสาร{several ? ` (${combined.items.length} รายการ)` : ''}</span>
        <Badge variant="outline">ยังไม่บันทึก</Badge>
      </div>
      <ul className="mt-1.5 space-y-1.5">
        {combined.items.map((item) => (
          <li key={item.id} className={cn('leading-relaxed', item.state !== 'applies' && 'text-muted-foreground')} data-testid="hermes-doc-proposal-item">
            <span className={cn(item.state === 'superseded' && 'line-through')}>{item.summary}</span>
            {item.stale && item.state === 'applies' && <Badge variant="warning" className="ml-1.5">เอกสารเปลี่ยนไปหลังจากเสนอ</Badge>}
            {item.state !== 'applies' && <span className="block text-xs">{STATE_NOTE[item.state]}{item.state === 'error' && item.error ? `: ${item.error}` : ''}</span>}
            {several && combined.editable && (
              <button type="button" disabled={proposals.busy} onClick={() => void proposals.reject(item.id)} className="ml-1.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-destructive disabled:opacity-50">
                ปฏิเสธรายการนี้
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-muted-foreground" data-testid="hermes-doc-proposal-fields">
        {combined.fields.length ? `ตัวอย่างบนหน้ากระดาษแสดงการแก้ไข: ${combined.fields.map((f) => (f.count > 1 ? `${f.title} (${f.count} จุด)` : f.title)).join(' · ')}` : 'ไม่มีการเปลี่ยนแปลงกับเอกสารฉบับปัจจุบัน'}
      </p>
      {combined.details.length > 0 && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" data-testid="hermes-doc-proposal-details">
          {open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          {open ? 'ซ่อนรายละเอียด' : 'รายละเอียดก่อน/หลัง'}
        </button>
      )}
      {open && (
        <ul className="mt-1.5 max-h-64 space-y-1.5 overflow-y-auto rounded-xl bg-background/70 p-2 text-xs" data-testid="hermes-doc-proposal-changes">
          {combined.details.map((c, i) => (
            <li key={i}>
              <p className="font-medium">{MARK[c.kind]} {c.label}</p>
              {c.kind !== 'added' && <p className="whitespace-pre-wrap text-muted-foreground line-through decoration-muted-foreground/50">{c.before}</p>}
              {c.kind !== 'removed' && <p className="whitespace-pre-wrap">{c.after}</p>}
            </li>
          ))}
          {combined.changes.length > combined.details.length && <li className="text-muted-foreground">และอีก {combined.changes.length - combined.details.length} จุด — ดูทั้งหมดได้บนหน้ากระดาษ</li>}
        </ul>
      )}
      {combined.editable ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={proposals.busy || applicable === 0} onClick={() => void proposals.acceptAll()} data-testid="hermes-doc-proposal-accept">
            {proposals.busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <Check aria-hidden />}
            {several ? `ยอมรับทั้งหมด (${applicable})` : 'ยอมรับ'}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={proposals.busy} onClick={() => void proposals.reject()} data-testid="hermes-doc-proposal-reject">
            <X aria-hidden />
            {several ? 'ปฏิเสธทั้งหมด' : 'ปฏิเสธ'}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={toggleOriginal} aria-pressed={original} data-testid="hermes-doc-proposal-original">
            {original ? 'ดูตัวอย่างข้อเสนอ' : 'ดูเอกสารเดิม'}
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">เอกสารนี้ไม่ใช่ฉบับร่างแล้ว จึงยอมรับข้อเสนอไม่ได้</p>
      )}
    </article>
  )
}
