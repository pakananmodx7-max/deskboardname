import { useState } from 'react'
import { Archive, ArchiveRestore, Copy, Eye, LayoutTemplate, Lock, Pencil, Play } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { ExamNotInstalled } from '@/features/exam-studio/exam-ui'
import { CHOICE_LETTERS } from '@/features/exam-studio/model'
import { parseGeometry } from '@/features/exam-studio/omr/geometry'
import { downloadBytes, loadSheetKit, openBytes } from '@/features/exam-studio/omr/sheet-assets'
import { PREVIEW_SHEET_CODE } from '@/features/exam-studio/omr/sheet-code'
import { templateFits } from '@/features/exam-studio/omr/template-fit'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listSheetTemplates, saveSheetTemplate, setSheetTemplateStatus, type SheetTemplate } from '@/services/exam-sheet-service'
import { listExamSessions } from '@/services/exam-studio-service'

/**
 * คลังแม่แบบ — saved objective answer sheet layouts: open with an exam that fits, copy, rename,
 * preview, archive. A version that has printed sheets is locked; editing it makes the next version.
 */
export function ExamTemplatesPage() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const data = useLoad(async () => {
    const [templates, exams] = await Promise.all([listSheetTemplates(), listExamSessions()])
    return { templates, exams }
  })
  const [filter, setFilter] = useState<'active' | 'archived'>('active')
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [archiving, setArchiving] = useState<SheetTemplate | null>(null)
  const [useWith, setUseWith] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  if (data.loading) return <SkeletonRows rows={4} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.templates.installed) return <ExamNotInstalled needs="0048" part="คลังแม่แบบกระดาษคำตอบ" />
  const all = data.data.templates.items
  const exams = data.data.exams.items.filter((e) => e.status !== 'archived')
  const shown = all.filter((t) => t.status === filter)

  async function act(job: () => Promise<void>, done: string) {
    if (busy) return
    setBusy(true)
    try { await job(); toast(done, 'success'); data.reload() } catch (err) { toast(learningErrorMessage(err, 'ทำรายการไม่สำเร็จ กรุณาลองใหม่'), 'error') } finally { setBusy(false) }
  }

  async function preview(t: SheetTemplate) {
    if (busy) return
    setBusy(true)
    try {
      const v = t.versions[0]
      const kit = await loadSheetKit()
      const out = await kit.render({
        geometry: parseGeometry(v.geometry), spec: v.spec, paper: 'a4x2', fonts: kit.fonts, qrCreate: kit.qrCreate,
        text: { school: v.spec.schoolName, examTitle: `ตัวอย่างแม่แบบ: ${t.name}`, subject: 'รายวิชา (รหัสวิชา)', term: 'ภาคเรียนที่ – ปีการศึกษา –', score: `ปรนัย ${v.spec.questionCount} ข้อ` },
        sheets: [{ code: PREVIEW_SHEET_CODE, kind: 'generic' }, { code: PREVIEW_SHEET_CODE, kind: 'personalized', studentName: 'ชื่อ นามสกุล (ตัวอย่าง)', studentCode: '00000', classroomName: 'ห้อง', number: 1 }],
      })
      if (!openBytes(out.bytes)) downloadBytes(out.bytes, 'ตัวอย่างแม่แบบ.pdf')
    } catch (err) { toast(learningErrorMessage(err, 'สร้างตัวอย่างไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4" data-testid="template-library">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">คลังแม่แบบ</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">แม่แบบกระดาษคำตอบปรนัยที่บันทึกไว้ ใช้ซ้ำได้กับรายการสอบที่มีจำนวนข้อ ตัวเลือก และชุดข้อสอบตรงกัน แม่แบบกระดาษข้อเขียนจะเพิ่มในระยะถัดไป</p>
        </div>
        <Button asChild><Link to={`${STUDIO_BASE}/sheets`} data-testid="template-new"><LayoutTemplate />สร้างแม่แบบจากรายการสอบ</Link></Button>
      </div>
      <Chips label="สถานะแม่แบบ" value={filter} onChange={setFilter} options={[{ key: 'active', label: 'ใช้งานอยู่', count: all.filter((t) => t.status === 'active').length }, { key: 'archived', label: 'เก็บถาวร', count: all.filter((t) => t.status === 'archived').length }]} />

      {shown.length === 0 ? (
        <EmptyState icon={LayoutTemplate} title={filter === 'active' ? 'ยังไม่มีแม่แบบที่บันทึกไว้' : 'ไม่มีแม่แบบที่เก็บถาวร'} testId="template-empty">
          {filter === 'active' && <p>เปิด “ออกแบบกระดาษคำตอบ” เลือกรายการสอบ แล้วกดบันทึกแม่แบบ</p>}
        </EmptyState>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {shown.map((t) => {
            const v = t.versions[0]
            const fits = exams.filter((e) => templateFits(t, e))
            const printed = t.versions.reduce((n, x) => n + x.sheetCount, 0)
            const chosen = useWith[t.id] ?? fits[0]?.id ?? ''
            return (
              <li key={t.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="template-card">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold leading-snug" data-testid="template-name">{t.name}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{v.spec.questionCount} ข้อ · {v.spec.choiceCount} ตัวเลือก ({CHOICE_LETTERS[v.spec.choiceStyle].slice(0, v.spec.choiceCount).join(' ')}){v.spec.setLabels.length ? ` · ชุด ${v.spec.setLabels.join(', ')}` : ''}</p>
                  </div>
                  <Pill tone={v.sheetCount > 0 ? 'warning' : 'muted'}><span className="inline-flex items-center gap-1" data-testid="template-version">{v.sheetCount > 0 && <Lock className="size-3" aria-hidden="true" />}เวอร์ชัน {v.version}</span></Pill>
                </div>
                <p className="text-xs text-muted-foreground">แก้ไขล่าสุด {thaiDate(t.updatedAt)} · ออกกระดาษไปแล้ว {printed} ใบ{v.sheetCount > 0 ? ' · เวอร์ชันนี้ถูกใช้พิมพ์แล้ว การแก้ไขจะบันทึกเป็นเวอร์ชันถัดไป' : ''}</p>
                {t.versions.length > 1 && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer" data-testid="template-history">ประวัติเวอร์ชัน ({t.versions.length})</summary>
                    <ul className="mt-1 space-y-0.5">
                      {t.versions.map((x) => <li key={x.id}>เวอร์ชัน {x.version} · {thaiDate(x.createdAt)} · ออกกระดาษ {x.sheetCount} ใบ · ตรวจสอบ {x.checksum.slice(0, 8)}</li>)}
                    </ul>
                  </details>
                )}
                {t.status === 'active' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {fits.length > 0 ? (
                      <>
                        <NativeSelect value={chosen} onChange={(e) => setUseWith((m) => ({ ...m, [t.id]: e.target.value }))} aria-label="รายการสอบที่ใช้กับแม่แบบนี้" className="min-w-0 flex-1" data-testid="template-exam">
                          {fits.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
                        </NativeSelect>
                        <Button type="button" size="sm" onClick={() => navigate(`${STUDIO_BASE}/sheets?exam=${chosen}&template=${t.id}`)} data-testid="template-open"><Play />เปิดใช้ / แก้ไข</Button>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground" data-testid="template-no-exam">ยังไม่มีรายการสอบที่ตรงกับแม่แบบนี้ ({v.spec.questionCount} ข้อ {v.spec.choiceCount} ตัวเลือก)</p>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void preview(t)} data-testid="template-preview"><Eye />ดูตัวอย่าง</Button>
                  {t.status === 'active' && <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming({ id: t.id, name: t.name })} data-testid="template-rename"><Pencil />เปลี่ยนชื่อ</Button>}
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => { await saveSheetTemplate(null, `${t.name} (สำเนา)`.slice(0, 120), v.spec, v.geometry) }, 'ทำสำเนาแม่แบบแล้ว')} data-testid="template-copy"><Copy />ทำสำเนา</Button>
                  {t.status === 'active'
                    ? <Button type="button" size="sm" variant="ghost" onClick={() => setArchiving(t)} data-testid="template-archive"><Archive />เก็บถาวร</Button>
                    : <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => setSheetTemplateStatus(t.id, 'active'), 'นำแม่แบบกลับมาใช้แล้ว')} data-testid="template-restore"><ArchiveRestore />นำกลับมาใช้</Button>}
                </div>
                {renaming?.id === t.id && (
                  <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const next = renaming.name.trim(); if (!next) return; void act(async () => { await saveSheetTemplate(t.id, next, v.spec, v.geometry); setRenaming(null) }, 'เปลี่ยนชื่อแล้ว') }}>
                    <Input value={renaming.name} onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} maxLength={120} aria-label="ชื่อแม่แบบ" className="min-w-0 flex-1" data-testid="template-rename-input" />
                    <Button type="submit" size="sm" disabled={busy} data-testid="template-rename-save">บันทึกชื่อ</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>ยกเลิก</Button>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title="เก็บแม่แบบนี้ถาวร?"
        description={`“${archiving?.name ?? ''}” จะไม่แสดงให้เลือกใช้ แต่กระดาษคำตอบที่พิมพ์จากแม่แบบนี้ยังอ่านได้ตามปกติ และนำกลับมาใช้ได้ภายหลัง`}
        confirmLabel="เก็บถาวร"
        onConfirm={async () => { const t = archiving; setArchiving(null); if (t) await act(() => setSheetTemplateStatus(t.id, 'archived'), 'เก็บแม่แบบถาวรแล้ว') }}
      />
    </div>
  )
}
