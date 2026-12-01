import { Check, ChevronDown, ChevronUp, FileText, Loader2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { ProposalView } from '@/features/smart-documents/agent/proposal-view'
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

const services = async () => {
  const [{ getStudioServices }, view] = await Promise.all([import('@/features/smart-documents/studio-services'), import('@/features/smart-documents/agent/proposal-view')])
  return { api: getStudioServices(dataMode === 'demo' || !supabase ? null : supabase).api, loadProposals: view.loadProposals }
}

export interface DocumentProposals {
  items: ProposalView[]
  editable: boolean
  busyId: string | null
  message: { tone: 'ok' | 'error'; text: string } | null
  accept(item: ProposalView): Promise<void>
  reject(item: ProposalView): Promise<void>
}

export function useDocumentProposals(documentId: string | undefined): DocumentProposals {
  const [state, setState] = useState<{ documentId: string; items: ProposalView[]; editable: boolean } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<DocumentProposals['message']>(null)
  const current = useRef(documentId)

  const read = useCallback(async () => {
    const id = current.current
    if (!ENABLE_SMART_DOCUMENTS || !id) return
    try {
      const { api, loadProposals } = await services()
      const { proposals, editable } = await loadProposals(api, id)
      if (current.current === id) setState({ documentId: id, items: proposals, editable })
    } catch {
      // a document the teacher cannot read, or no connection: no cards
      if (current.current === id) setState({ documentId: id, items: [], editable: false })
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

  const decide = async (item: ProposalView, accept: boolean) => {
    setBusyId(item.id)
    setMessage(null)
    try {
      const { api } = await services()
      if (accept) await api.acceptChangeSet(item.changeSet)
      else await api.rejectChangeSet(item.id)
      setMessage({ tone: 'ok', text: accept ? 'ยอมรับแล้ว — เอกสารอัปเดตเป็นฉบับแก้ไขใหม่' : 'ปฏิเสธข้อเสนอแล้ว เอกสารไม่เปลี่ยน' })
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message || 'ทำรายการไม่สำเร็จ' })
    } finally {
      setBusyId(null)
      window.dispatchEvent(new CustomEvent(DOCUMENT_CHANGED_EVENT, { detail: { documentId: item.documentId } }))
    }
  }

  const shown = state && state.documentId === documentId ? state : null
  return { items: shown?.items ?? [], editable: shown?.editable ?? false, busyId, message, accept: (i) => decide(i, true), reject: (i) => decide(i, false) }
}

const MARK = { added: '＋', removed: '−', changed: '～' } as const

export function DocumentProposalCard({ item, editable, busy, onAccept, onReject }: { item: ProposalView; editable: boolean; busy: boolean; onAccept: () => void; onReject: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <article className="rounded-2xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="hermes-doc-proposal">
      <div className="flex flex-wrap items-center gap-1.5">
        <FileText className="size-4 text-primary" aria-hidden />
        <span className="text-xs font-semibold">ข้อเสนอแก้ไขเอกสาร</span>
        {!item.byAssistant && <Badge variant="secondary">ผู้ใช้</Badge>}
        {item.stale && <Badge variant="warning">เอกสารเปลี่ยนไปหลังจากเสนอ</Badge>}
      </div>
      <p className="mt-1.5 leading-relaxed">{item.summary}</p>
      {item.error ? (
        <p className="mt-1 text-xs text-destructive">ใช้กับเอกสารฉบับปัจจุบันไม่ได้: {item.error}</p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground" data-testid="hermes-doc-proposal-fields">
          จะแก้ไข: {item.fields.map((f) => (f.count > 1 ? `${f.title} (${f.count} จุด)` : f.title)).join(' · ') || 'ไม่มีการเปลี่ยนแปลง'}
        </p>
      )}
      {!item.error && item.changes.length > 0 && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" data-testid="hermes-doc-proposal-details">
          {open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          {open ? 'ซ่อนรายละเอียด' : 'ดูก่อน/หลัง'}
        </button>
      )}
      {open && (
        <ul className="mt-1.5 max-h-64 space-y-1.5 overflow-y-auto rounded-xl bg-background/70 p-2 text-xs" data-testid="hermes-doc-proposal-changes">
          {item.changes.map((c, i) => (
            <li key={i}>
              <p className="font-medium">{MARK[c.kind]} {c.label}</p>
              {c.kind !== 'added' && <p className="whitespace-pre-wrap text-muted-foreground line-through decoration-muted-foreground/50">{c.before}</p>}
              {c.kind !== 'removed' && <p className="whitespace-pre-wrap">{c.after}</p>}
            </li>
          ))}
          {item.total > item.changes.length && <li className="text-muted-foreground">และอีก {item.total - item.changes.length} จุด — ดูทั้งหมดได้ในเอกสารหลังยอมรับ (ย้อนกลับได้จากประวัติ)</li>}
        </ul>
      )}
      {editable ? (
        <div className="mt-2 flex gap-2">
          <Button type="button" size="sm" disabled={busy || !!item.error} onClick={onAccept} data-testid="hermes-doc-proposal-accept">
            {busy ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <Check aria-hidden />}
            ยอมรับ
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onReject} data-testid="hermes-doc-proposal-reject">
            <X aria-hidden />
            ปฏิเสธ
          </Button>
        </div>
      ) : (
        <p className={cn('mt-2 text-xs text-muted-foreground')}>เอกสารนี้ไม่ใช่ฉบับร่างแล้ว จึงยอมรับข้อเสนอไม่ได้</p>
      )}
    </article>
  )
}
