import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, Info, Save, School } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { ExamNotInstalled } from '@/features/exam-studio/exam-ui'
import {
  checkExam, CHOICE_LETTERS, emptyDraft, equalQuestionScore, EXAM_FORMAT_LABEL, EXAM_FORMATS, EXAM_TYPE_LABEL, EXAM_TYPES, formatScore, parseCount,
  SECTION_KIND_LABEL, sectionsForFormat, SET_LABELS, type ChoiceStyle, type ExamDraft, type ExamFormat, type ExamSectionDraft, type ExamType, type RoomColumn,
} from '@/features/exam-studio/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getExamOptions, getExamSession, getMyRoomOptions, saveExamSession, setExamSessionStatus, toDraft } from '@/services/exam-studio-service'

/**
 * สร้าง / แก้ไขรายการสอบ. The teacher sets counts and marks only — no question text. The summary
 * on the right keeps the running total next to the exam's full marks, and saving is refused (here
 * and again in the database) while they differ.
 */
export function ExamEditorPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const options = useLoad(getExamOptions)
  // every room the teacher owns, offered when the subject is typed in
  const myRooms = useLoad(getMyRoomOptions)
  const existing = useLoad(() => (examId ? getExamSession(examId) : Promise.resolve({ installed: true, item: null })), [examId])
  // the form state for the exam being edited is kept per loaded exam (no effect needed):
  // `edited` holds the teacher's changes, and until there are any the loaded exam is shown
  const [edited, setEdited] = useState<{ key: string; draft: ExamDraft } | null>(null)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)

  const loaded = existing.data?.item ?? null
  const key = loaded ? `${loaded.id}:${loaded.updatedAt}` : 'new'
  const noSubjects = (options.data ?? []).length === 0
  const base = useMemo(() => (loaded ? toDraft(loaded) : { ...emptyDraft(), subjectMode: noSubjects ? 'typed' as const : 'system' as const }), [loaded, noSubjects])
  const draft = edited?.key === key ? edited.draft : base
  const setDraft = (next: (d: ExamDraft) => ExamDraft) => setEdited((e) => ({ key, draft: next(e?.key === key ? e.draft : base) }))

  const typed = draft.subjectMode === 'typed'
  const subject = typed ? null : options.data?.find((s) => s.id === draft.subjectId) ?? null
  const columnsByRoom = useMemo(() => new Map<string, RoomColumn[]>((subject?.rooms ?? []).map((r) => [r.classroomId, r.columns])), [subject])
  const check = checkExam(draft, columnsByRoom)
  const problemAt = (at: string) => (touched ? check.problems.find((p) => p.at === at)?.message : undefined)
  const set = (patch: Partial<ExamDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const setSection = (i: number, patch: Partial<ExamSectionDraft>) => setDraft((d) => ({ ...d, sections: d.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))

  if (options.loading || existing.loading || myRooms.loading) return <SkeletonRows rows={6} />
  if (options.error) return <ErrorState message={options.error} onRetry={options.reload} />
  if (myRooms.error) return <ErrorState message={myRooms.error} onRetry={myRooms.reload} />
  if (existing.error) return <ErrorState message={existing.error} onRetry={existing.reload} />
  if (!existing.data?.installed) return <ExamNotInstalled />
  if (examId && !loaded) return <EmptyState title="ไม่พบรายการสอบนี้" testId="exam-missing"><Button asChild variant="outline" className="mt-2"><Link to={`${STUDIO_BASE}/list`}>กลับรายการสอบ</Link></Button></EmptyState>
  if (loaded?.status === 'archived') return <EmptyState title="รายการสอบนี้ถูกเก็บถาวรแล้ว" testId="exam-archived"><p className="text-sm text-muted-foreground">นำกลับมาใช้จากหน้ารายการสอบก่อนจึงจะแก้ไขได้</p><Button asChild variant="outline" className="mt-2"><Link to={`${STUDIO_BASE}/list`}>กลับรายการสอบ</Link></Button></EmptyState>
  if (noSubjects && (myRooms.data ?? []).length === 0) return <EmptyState icon={School} title="ยังไม่มีห้องเรียน" testId="exam-no-subject"><p className="text-sm text-muted-foreground">สร้างห้องเรียนและเพิ่มนักเรียนก่อน จึงจะสร้างรายการสอบได้ (รายชื่อบนใบคำตอบมาจากห้องเรียน)</p><Button asChild className="mt-2"><Link to="/teacher/classrooms">ไปที่ห้องเรียน</Link></Button></EmptyState>

  const pickSubject = (id: string) => {
    const s = options.data?.find((o) => o.id === id)
    set({ subjectId: id, rooms: [], academicYear: draft.academicYear || s?.academicYear || '', semester: draft.semester || s?.semester || '' })
  }
  // switching between a system subject and a typed one clears the rooms: each offers different rooms
  const pickMode = (mode: ExamDraft['subjectMode']) => { if (mode !== draft.subjectMode) set({ subjectMode: mode, rooms: [] }) }
  const roomList = typed ? myRooms.data ?? [] : subject?.rooms ?? []
  const toggleRoom = (classroomId: string) => set({
    rooms: draft.rooms.some((r) => r.classroomId === classroomId) ? draft.rooms.filter((r) => r.classroomId !== classroomId) : [...draft.rooms, { classroomId, sgsColumnId: '' }],
  })
  const toggleScores = (i: number, on: boolean) => {
    const s = draft.sections[i]
    const n = parseCount(s.questionCount) ?? 0
    const each = equalQuestionScore(s)
    setSection(i, { questionScores: on ? Array.from({ length: n }, () => (each !== null && Number.isInteger(each * 100) ? formatScore(each) : '')) : null })
  }
  const changeCount = (i: number, text: string) => {
    const s = draft.sections[i]
    const n = parseCount(text)
    setSection(i, { questionCount: text, questionScores: s.questionScores && n ? Array.from({ length: n }, (_, k) => s.questionScores?.[k] ?? '') : s.questionScores })
  }

  const save = async (markReady: boolean) => {
    setTouched(true)
    if (check.problems.length > 0) { toast(`ยังบันทึกไม่ได้: ${check.problems[0].message}`, 'error'); return }
    setSaving(true)
    try {
      const id = await saveExamSession(draft)
      if (markReady) await setExamSessionStatus(id, 'ready')
      toast(markReady ? 'บันทึกและตั้งเป็นพร้อมใช้งานแล้ว' : 'บันทึกฉบับร่างแล้ว')
      navigate(`${STUDIO_BASE}/list`)
    } catch (err) { toast(learningErrorMessage(err, 'บันทึกรายการสอบไม่สำเร็จ'), 'error') } finally { setSaving(false) }
  }

  const totalOk = check.maxScore !== null && check.maxScore > 0 && !check.problems.some((p) => p.at === 'total' || p.at.startsWith('section:'))

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(false) }} noValidate data-testid="exam-editor">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm"><Link to={`${STUDIO_BASE}/list`}><ArrowLeft />รายการสอบ</Link></Button>
        <h1 className="min-w-0 flex-1 text-lg font-semibold">{examId ? 'แก้ไขรายการสอบ' : 'สร้างรายการสอบ'}</h1>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="min-w-0 space-y-4 xl:col-span-2">
          <Panel title="1. ข้อมูลการสอบ">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ชื่อการสอบ" required error={problemAt('title')} className="sm:col-span-2">
                <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} placeholder="เช่น สอบกลางภาค ภาคเรียนที่ 2" data-testid="exam-title" />
              </Field>
              <Field label="ประเภทการสอบ" required>
                <NativeSelect value={draft.examType} onChange={(e) => set({ examType: e.target.value as ExamType })} data-testid="exam-type">
                  {EXAM_TYPES.map((t) => <option key={t} value={t}>{EXAM_TYPE_LABEL[t]}</option>)}
                </NativeSelect>
              </Field>
              <div className="space-y-2 sm:col-span-2" data-testid="exam-subject-block">
                <p className="text-sm font-medium">รายวิชา<span className="text-destructive" aria-hidden="true"> *</span></p>
                <Chips<ExamDraft['subjectMode']> label="รายวิชา" value={draft.subjectMode} onChange={pickMode} options={[
                  { key: 'system', label: 'วิชาของฉันในระบบ' },
                  { key: 'typed', label: 'พิมพ์ชื่อวิชาเอง' },
                ]} />
                {typed ? (
                  <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                    <Field label="ชื่อวิชา" required error={problemAt('subjectLabel')} hint="สำหรับวิชาที่ไม่ได้อยู่ในรายวิชาของคุณ เช่น สอนแทน ชื่อนี้พิมพ์บนใบคำตอบและรายงาน">
                      <Input value={draft.subjectLabel} onChange={(e) => set({ subjectLabel: e.target.value })} maxLength={200} placeholder="เช่น ภาษาอังกฤษเพิ่มเติม" data-testid="exam-subject-label" />
                    </Field>
                    <Field label="รหัสวิชา (ถ้ามี)">
                      <Input value={draft.subjectCodeLabel} onChange={(e) => set({ subjectCodeLabel: e.target.value })} maxLength={30} placeholder="เช่น อ31201" data-testid="exam-subject-code-label" />
                    </Field>
                  </div>
                ) : noSubjects ? (
                  <p className="text-sm text-muted-foreground" data-testid="exam-no-system-subject">คุณยังไม่มีรายวิชาในระบบ เลือก "พิมพ์ชื่อวิชาเอง" หรือ <Link to="/teacher/subjects" className="text-primary underline">สร้างรายวิชา</Link></p>
                ) : (
                  <Field label="เลือกรายวิชา" required error={problemAt('subjectId')} hint={examId ? 'เปลี่ยนรายวิชาจะล้างห้องเรียนที่เลือกไว้' : undefined}>
                    <NativeSelect value={draft.subjectId} onChange={(e) => pickSubject(e.target.value)} data-testid="exam-subject">
                      <option value="">เลือกรายวิชา</option>
                      {(options.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.subjectCode ? ` (${s.subjectCode})` : ''}</option>)}
                    </NativeSelect>
                  </Field>
                )}
              </div>
              <Field label="ภาคเรียน"><Input value={draft.semester} onChange={(e) => set({ semester: e.target.value })} maxLength={10} inputMode="numeric" placeholder="เช่น 2" data-testid="exam-semester" /></Field>
              <Field label="ปีการศึกษา"><Input value={draft.academicYear} onChange={(e) => set({ academicYear: e.target.value })} maxLength={10} inputMode="numeric" placeholder="เช่น 2569" data-testid="exam-year" /></Field>
              <Field label="วันที่สอบ" error={problemAt('examDate')}><Input type="date" value={draft.examDate} onChange={(e) => set({ examDate: e.target.value })} data-testid="exam-date" /></Field>
              <Field label="คะแนนเต็มของการสอบ" required error={problemAt('maxScore')}>
                <Input value={draft.maxScore} onChange={(e) => set({ maxScore: e.target.value })} inputMode="decimal" placeholder="เช่น 30" data-testid="exam-max" />
              </Field>
            </div>
          </Panel>

          <Panel title="2. รูปแบบและคะแนน" note="กำหนดเฉพาะจำนวนข้อและคะแนน ไม่ต้องกรอกโจทย์">
            <Chips<ExamFormat> label="รูปแบบการสอบ" value={draft.format} onChange={(format) => set({ format, sections: sectionsForFormat(format, draft.sections) })}
              options={EXAM_FORMATS.map((f) => ({ key: f, label: EXAM_FORMAT_LABEL[f] }))} />
            <div className="mt-3 space-y-3">
              {draft.sections.map((s, i) => {
                const each = equalQuestionScore(s)
                const error = problemAt(`section:${i}`)
                return (
                  <fieldset key={s.kind} className={cn('rounded-xl border p-3', error ? 'border-destructive' : 'border-border')} data-testid={`exam-section-${s.kind}`}>
                    <legend className="px-1 text-sm font-semibold">ส่วน{SECTION_KIND_LABEL[s.kind]}</legend>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Field label="จำนวนข้อ" required><Input value={s.questionCount} onChange={(e) => changeCount(i, e.target.value)} inputMode="numeric" placeholder={s.kind === 'objective' ? 'เช่น 40' : 'เช่น 2'} data-testid={`exam-${s.kind}-count`} /></Field>
                      <Field label="คะแนนเต็มของส่วนนี้" required><Input value={s.maxScore} onChange={(e) => setSection(i, { maxScore: e.target.value })} inputMode="decimal" placeholder={s.kind === 'objective' ? 'เช่น 20' : 'เช่น 10'} data-testid={`exam-${s.kind}-max`} /></Field>
                      {s.kind === 'objective' && (
                        <>
                          <Field label="จำนวนตัวเลือก">
                            <NativeSelect value={String(s.choiceCount)} onChange={(e) => setSection(i, { choiceCount: Number(e.target.value) })} data-testid="exam-choice-count">
                              {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} ตัวเลือก</option>)}
                            </NativeSelect>
                          </Field>
                          <Field label="รูปแบบตัวเลือก">
                            <NativeSelect value={s.choiceStyle} onChange={(e) => setSection(i, { choiceStyle: e.target.value as ChoiceStyle })} data-testid="exam-choice-style">
                              <option value="thai">{CHOICE_LETTERS.thai.slice(0, s.choiceCount).join(' ')}</option>
                              <option value="latin">{CHOICE_LETTERS.latin.slice(0, s.choiceCount).join(' ')}</option>
                            </NativeSelect>
                          </Field>
                        </>
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="inline-flex min-h-10 items-center gap-2 text-sm">
                        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={s.questionScores !== null} onChange={(e) => toggleScores(i, e.target.checked)} data-testid={`exam-${s.kind}-weights`} />
                        กำหนดคะแนนรายข้อเอง
                      </label>
                      {s.questionScores === null && each !== null && (
                        <span className="text-sm text-muted-foreground" data-testid={`exam-${s.kind}-each`}>ข้อละ {formatScore(Math.round(each * 10000) / 10000)} คะแนน (เท่ากันทุกข้อ)</span>
                      )}
                    </div>
                    {s.questionScores !== null && (
                      s.questionScores.length === 0
                        ? <p className="mt-2 text-sm text-muted-foreground">กรอกจำนวนข้อก่อน</p>
                        : (
                          <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2" data-testid={`exam-${s.kind}-scores`}>
                            {s.questionScores.map((v, k) => (
                              <label key={k} className="text-xs text-muted-foreground">ข้อ {k + 1}
                                <Input value={v} inputMode="decimal" className="mt-0.5 h-9 px-2 text-sm" aria-label={`คะแนนข้อ ${k + 1}`}
                                  onChange={(e) => setSection(i, { questionScores: s.questionScores!.map((x, j) => (j === k ? e.target.value : x)) })} />
                              </label>
                            ))}
                          </div>
                        )
                    )}
                    {error && <p className="mt-2 text-sm text-destructive" role="alert">{error}</p>}
                  </fieldset>
                )
              })}
            </div>
            <fieldset className="mt-3">
              <legend className="text-sm font-medium">ชุดข้อสอบ <span className="font-normal text-muted-foreground">(ไม่เลือก = ชุดเดียว)</span></legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {SET_LABELS.map((l) => (
                  <label key={l} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm">
                    <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={draft.setLabels.includes(l)} data-testid={`exam-set-${l}`}
                      onChange={(e) => set({ setLabels: e.target.checked ? [...draft.setLabels, l] : draft.setLabels.filter((x) => x !== l) })} />
                    ชุด {l}
                  </label>
                ))}
              </div>
            </fieldset>
          </Panel>

          <Panel title={typed ? '3. ห้องเรียน' : '3. ห้องเรียนและช่องคะแนนปลายทาง'} note={typed
            ? 'เลือกได้ทุกห้องที่คุณดูแลในระบบ รายชื่อนักเรียนบนใบคำตอบมาจากห้องที่เลือก'
            : 'เลือกได้หลายห้อง ช่องคะแนนปลายทางคือช่องในสมุดคะแนนของห้องนั้น (เลือกภายหลังได้) การเลือกตรงนี้ยังไม่เขียนคะแนนใด ๆ'}>
            {typed && <p className="mb-3 rounded-xl border border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-2.5 text-sm" data-testid="exam-typed-note">วิชาที่พิมพ์เองไม่มีสมุดคะแนนในระบบ จึงบันทึกลงสมุดคะแนนและเผยแพร่ให้นักเรียนไม่ได้ · สร้างใบคำตอบ สแกน ตรวจข้อเขียน และดาวน์โหลด PDF / CSV ได้ตามปกติ</p>}
            {!typed && !subject ? <p className="text-sm text-muted-foreground">เลือกรายวิชาก่อน</p>
              : roomList.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="exam-no-rooms">{typed ? 'คุณยังไม่มีห้องเรียนในระบบ' : 'รายวิชานี้ยังไม่ได้ผูกกับห้องเรียน'}</p>
                : (
                  <ul className="space-y-2" data-testid="exam-rooms">
                    {roomList.map((r) => {
                      const picked = draft.rooms.find((x) => x.classroomId === r.classroomId)
                      const roomIssue = [...check.problems, ...check.warnings].find((p) => p.at === `room:${r.classroomId}`)
                      return (
                        <li key={r.classroomId} className={cn('rounded-xl border p-3', picked ? 'border-primary/50 bg-primary-light/40' : 'border-border')} data-testid="exam-room">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm font-medium">
                              <input type="checkbox" className="size-4 shrink-0 accent-[var(--primary)]" checked={Boolean(picked)} onChange={() => toggleRoom(r.classroomId)} data-testid="exam-room-check" />
                              <span className="break-words">{r.name}</span>
                              <span className="shrink-0 font-normal text-muted-foreground">{r.studentCount} คน</span>
                            </label>
                            {picked && !typed && (
                              <NativeSelect value={picked.sgsColumnId} aria-label={`ช่องคะแนนปลายทางของ ${r.name}`} className="w-full sm:w-64" data-testid="exam-room-column"
                                onChange={(e) => set({ rooms: draft.rooms.map((x) => (x.classroomId === r.classroomId ? { ...x, sgsColumnId: e.target.value } : x)) })}>
                                <option value="">ยังไม่เลือกช่องคะแนน</option>
                                {r.columns.map((c) => <option key={c.id} value={c.id}>{c.label} (เต็ม {formatScore(c.maxScore)})</option>)}
                              </NativeSelect>
                            )}
                          </div>
                          {picked && !typed && r.columns.length === 0 && <p className="mt-1 text-xs text-muted-foreground">ห้องนี้ยังไม่มีช่องคะแนนในสมุดคะแนน สร้างได้ที่แท็บคะแนนของรายวิชา</p>}
                          {picked && roomIssue && r.columns.length > 0 && <p className="mt-1 text-xs text-muted-foreground" data-testid="exam-room-note">{roomIssue.message}</p>}
                        </li>
                      )
                    })}
                  </ul>
                )}
            {problemAt('rooms') && <p className="mt-2 text-sm text-destructive" role="alert">{problemAt('rooms')}</p>}
          </Panel>

          <Panel title="4. หมายเหตุ (ไม่บังคับ)">
            <Textarea value={draft.note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} rows={3} placeholder="บันทึกสำหรับครู นักเรียนมองไม่เห็น" aria-label="หมายเหตุ" data-testid="exam-note" />
          </Panel>
        </div>

        <aside className="min-w-0 space-y-4 xl:sticky xl:top-4 xl:self-start">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-soft" aria-label="สรุปคะแนน" data-testid="exam-summary">
            <h2 className="text-sm font-semibold">สรุปคะแนน</h2>
            <dl className="mt-2 space-y-1.5 text-sm">
              {draft.sections.map((s) => (
                <div key={s.kind} className="flex justify-between gap-2">
                  <dt className="text-muted-foreground">{SECTION_KIND_LABEL[s.kind]} {s.questionCount.trim() || '–'} ข้อ</dt>
                  <dd className="tabular-nums">{s.maxScore.trim() || '–'}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-2 border-t border-border pt-1.5 font-medium"><dt>รวมทุกส่วน</dt><dd className="tabular-nums" data-testid="exam-section-total">{formatScore(check.sectionTotal)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">คะแนนเต็มของการสอบ</dt><dd className="tabular-nums">{check.maxScore !== null ? formatScore(check.maxScore) : '–'}</dd></div>
            </dl>
            <p className={cn('mt-3 flex items-start gap-2 rounded-xl p-2.5 text-sm', totalOk ? 'bg-[color-mix(in_srgb,var(--success)_12%,transparent)]' : 'bg-[color-mix(in_srgb,var(--warning)_16%,transparent)]')} data-testid="exam-total-status" data-ok={totalOk}>
              {totalOk ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
              <span>{totalOk ? 'คะแนนของทุกส่วนตรงกับคะแนนเต็ม' : (check.problems.find((p) => p.at === 'total' || p.at.startsWith('section:') || p.at === 'maxScore')?.message ?? 'กรอกจำนวนข้อและคะแนนให้ครบ')}</span>
            </p>
            <p className="mt-2 text-xs text-muted-foreground">ห้องเรียนที่เลือก {draft.rooms.length} ห้อง{draft.setLabels.length > 0 ? ` · ชุด ${SET_LABELS.filter((l) => draft.setLabels.includes(l)).join(', ')}` : ''}</p>
          </section>

          {touched && check.problems.length > 0 && (
            <section className="rounded-2xl border border-destructive/50 bg-card p-4" role="alert" data-testid="exam-problems">
              <h2 className="text-sm font-semibold text-destructive">ต้องแก้ก่อนบันทึก ({check.problems.length})</h2>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">{check.problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>
            </section>
          )}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />การบันทึกรายการสอบไม่ได้เขียนคะแนนและไม่แจ้งเตือนนักเรียน</p>

          <div className="flex flex-col gap-2">
            <Button type="submit" variant="outline" disabled={saving} data-testid="exam-save-draft"><Save />บันทึกฉบับร่าง</Button>
            <Button type="button" disabled={saving} onClick={() => void save(true)} data-testid="exam-save-ready"><CheckCircle2 />บันทึกและตั้งเป็นพร้อมใช้งาน</Button>
          </div>
        </aside>
      </div>
    </form>
  )
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Field({ label, required, hint, error, className, children }: { label: string; required?: boolean; hint?: string; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn('block text-sm', className)}>
      <span className="font-medium">{label}{required && <span className="text-destructive" aria-hidden="true"> *</span>}</span>
      <span className="mt-1 block">{children}</span>
      {hint && !error && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-destructive" role="alert">{error}</span>}
    </label>
  )
}
