import { useEffect, useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { learningErrorMessage } from '@/features/learning/errors'
import {
  CONFIRM_WORD, confirmMatches, deleteExamPermanently, previewExamDeletion, retryDeletionFiles,
  type ExamDeletionPreview, type ExamDeletionResult,
} from '@/services/exam-delete-service'

import { DELETION_LABEL } from './delete-labels'

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/**
 * ลบถาวร: preview first (counts, files, what is kept, what blocks), then the teacher types the exam's
 * title or DELETE. The server checks everything again; the dialog only reports what happened.
 */
export function DeleteExamDialog({ exam, onClose, onDeleted }: {
  exam: { id: string; title: string } | null
  onClose: () => void
  onDeleted: (result: ExamDeletionResult) => void
}) {
  // a fresh body per exam: no state carries over from the previous one
  return exam ? <DeleteExamBody key={exam.id} exam={exam} onClose={onClose} onDeleted={onDeleted} /> : null
}

function DeleteExamBody({ exam, onClose, onDeleted }: {
  exam: { id: string; title: string }
  onClose: () => void
  onDeleted: (result: ExamDeletionResult) => void
}) {
  const [preview, setPreview] = useState<ExamDeletionPreview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [leftover, setLeftover] = useState<ExamDeletionResult | null>(null)

  useEffect(() => {
    let live = true
    previewExamDeletion(exam.id)
      .then((p) => { if (live) setPreview(p) })
      .catch((e) => { if (live) setLoadError(learningErrorMessage(e, 'ตรวจสอบข้อมูลก่อนลบไม่สำเร็จ')) })
    return () => { live = false }
  }, [exam])

  const title = preview?.exam.title ?? exam.title
  const ready = Boolean(preview?.canDelete) && confirmMatches(typed, title) && !busy && !leftover

  const run = async () => {
    if (!ready) return
    setBusy(true); setFailure(null)
    try {
      const r = await deleteExamPermanently(exam.id, typed.trim())
      if (r.left.length > 0) setLeftover(r)
      else onDeleted(r)
    } catch (e) {
      setFailure(learningErrorMessage(e, 'ลบไม่สำเร็จ ข้อมูลทั้งหมดยังอยู่ครบ'))
    } finally { setBusy(false) }
  }

  const retry = async () => {
    if (!leftover) return
    setBusy(true)
    try {
      const r = await retryDeletionFiles(leftover.deletionId)
      if (r.left.length === 0) onDeleted({ ...leftover, left: [] })
      else setLeftover({ ...leftover, left: r.left })
    } catch (e) {
      setFailure(learningErrorMessage(e, 'ลบไฟล์ไม่สำเร็จ'))
    } finally { setBusy(false) }
  }

  const rows = preview ? DELETION_LABEL.filter(([k]) => (preview.counts[k] ?? 0) > 0) : []
  const files = preview ? preview.files.scans + preview.files.assets : 0

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) { if (leftover) onDeleted(leftover); else onClose() } }}>
      <DialogContent data-testid="exam-delete-dialog">
        <DialogHeader>
          <DialogTitle>ลบรายการสอบนี้ถาวร?</DialogTitle>
          <DialogDescription>ลบแล้วกู้คืนไม่ได้ ถ้ายังอาจใช้อีกให้เลือก "เก็บถาวร" แทน</DialogDescription>
        </DialogHeader>

        <p className="break-words rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm font-medium" data-testid="exam-delete-title">{title}</p>

        {!preview && !loadError && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="exam-delete-loading">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />กำลังตรวจสอบข้อมูลที่เชื่อมกับรายการนี้…
          </p>
        )}
        {loadError && <Notice tone="danger" alert testId="exam-delete-load-error">{loadError}</Notice>}

        {preview && !leftover && (
          <div className="space-y-3">
            {preview.blockers.map((b) => (
              <Notice key={b.code} tone="danger" alert title="ลบถาวรไม่ได้" testId={`exam-delete-blocker-${b.code}`}>{b.message}</Notice>
            ))}
            <section aria-labelledby="exam-delete-what" className="space-y-1.5">
              <h3 id="exam-delete-what" className="text-sm font-semibold">{preview.canDelete ? 'ข้อมูลที่จะถูกลบ' : 'ข้อมูลที่เชื่อมกับรายการนี้ (ยังไม่ถูกลบ)'}</h3>
              {rows.length === 0 && files === 0
                ? <p className="text-sm text-muted-foreground">มีเฉพาะตัวรายการสอบ ไม่มีข้อมูลอื่นเชื่อมอยู่</p>
                : (
                  <ul className="divide-y divide-border rounded-lg border border-border text-sm" data-testid="exam-delete-counts">
                    {rows.map(([k, label]) => (
                      <li key={k} className="flex items-start justify-between gap-3 px-3 py-1.5" data-testid={`exam-delete-count-${k}`}>
                        <span className="min-w-0 break-words">{label}</span>
                        <span className="shrink-0 tabular-nums font-medium">{preview.counts[k].toLocaleString('th-TH')}</span>
                      </li>
                    ))}
                    {files > 0 && (
                      <li className="flex items-start justify-between gap-3 px-3 py-1.5" data-testid="exam-delete-files">
                        <span className="min-w-0 break-words">ไฟล์ภาพที่เก็บไว้ (ภาพสแกน {preview.files.scans} · ภาพในเอกสาร {preview.files.assets})</span>
                        <span className="shrink-0 tabular-nums font-medium">{files} ไฟล์ · {size(preview.files.scanBytes + preview.files.assetBytes)}</span>
                      </li>
                    )}
                  </ul>
                )}
            </section>
            <Notice tone="info" title="สิ่งที่ไม่ถูกลบ" testId="exam-delete-kept">
              ข้อมูลนักเรียน ห้องเรียน รายวิชา คะแนนในสมุดคะแนน (sgs_scores) งานที่ส่ง แม่แบบกระดาษคำตอบ
              {preview.kept.gradebookColumns > 0 && ` · ช่องคะแนนในสมุดคะแนนที่ผูกไว้ ${preview.kept.gradebookColumns} ช่อง (ลบเฉพาะการผูก)`}
              {preview.kept.sharedDocs > 0 && ` · เอกสารข้อเขียนที่เป็นแม่แบบหรือใช้กับการสอบอื่น ${preview.kept.sharedDocs} ฉบับ (แยกออกจากรายการนี้เท่านั้น)`}
            </Notice>
            {preview.canDelete && (
              <label className="block space-y-1.5 text-sm">
                <span>พิมพ์ชื่อรายการสอบด้านบน หรือพิมพ์คำว่า <strong className="font-mono">{CONFIRM_WORD}</strong> เพื่อยืนยัน</span>
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
                  aria-label="ยืนยันการลบถาวร" data-testid="exam-delete-confirm-input" />
              </label>
            )}
          </div>
        )}

        {leftover && (
          <Notice tone="warning" alert title="ลบข้อมูลแล้ว แต่ยังลบไฟล์ไม่ครบ" testId="exam-delete-leftover">
            ลบรายการสอบและข้อมูลที่เชื่อมอยู่เรียบร้อยแล้ว ยังเหลือไฟล์ภาพ {leftover.left.length} จาก {leftover.expected} ไฟล์ในโฟลเดอร์ของคุณ
            ไฟล์เหล่านี้ไม่มีข้อมูลใดชี้ถึงแล้วและไม่มีใครเห็น กด "ลองลบไฟล์อีกครั้ง" ได้
          </Notice>
        )}
        {failure && <Notice tone="danger" alert testId="exam-delete-error">{failure}</Notice>}

        <DialogFooter>
          {leftover ? (
            <>
              <Button type="button" variant="outline" onClick={() => onDeleted(leftover)} disabled={busy}>ปิด</Button>
              <Button type="button" onClick={retry} disabled={busy} data-testid="exam-delete-retry">
                {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}ลองลบไฟล์อีกครั้ง
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>ยกเลิก</Button>
              <Button type="button" variant="destructive" onClick={run} disabled={!ready} data-testid="exam-delete-confirm">
                {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}ลบถาวร
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
