import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArchiveRestore, ChevronLeft, Eye, EyeOff, ImagePlus, Save, Send, ShieldCheck, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { MediaCover } from '@/features/media/media-ui'
import {
  AUDIENCE_LABEL, CATEGORY_LABEL, checkMediaCover, MEDIA_CATEGORIES, MEDIA_STATUS_LABEL, normalizeMediaUrl, publishProblems, splitObjectives,
  type DisplayMode, type MediaAudience, type MediaCategory, type MediaInput, type MediaStatus, type MediaTargets,
} from '@/features/media/model'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { ErrorState, Pill, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { useAuth } from '@/lib/auth-context'
import { trackLabel, type GuestTrack } from '@/features/guest-media/model'
import { getGuestTracks, getMediaGuestTracks, isGuestLibraryInstalled, setMediaGuestTracks } from '@/services/guest-media-service'
import { cn } from '@/lib/utils'
import {
  getEmbedHosts, getMediaItem, getMediaScope, getMediaTargets, saveMedia, setMediaCover, setMediaStatus, setMediaTargets, uploadMediaCover,
  type MediaScope, type MediaWithCover,
} from '@/services/learning-media-service'

/**
 * /teacher/media/new and /teacher/media/:mediaId — one media item: what it is, where it lives
 * (an https link), how it is shown (a new tab by default; inside the page only for allowlisted
 * sites), and who receives it (rooms, every room of chosen subjects, or — admins only — the whole
 * school). The database checks every one of these again; this form only explains the rules.
 */

const STATUS_TONE: Record<MediaStatus, Tone> = { draft: 'warning', published: 'secondary', hidden: 'muted', archived: 'muted' }
const EMPTY: MediaInput = { title: '', description: null, howToUse: null, objectives: [], category: 'educational_game', url: '', displayMode: 'external', audience: 'classrooms', featured: false }

export function TeacherMediaEditorPage() {
  const { mediaId } = useParams()
  const { profile } = useAuth()
  const scope = useLoad(getMediaScope)
  const hosts = useLoad(getEmbedHosts)
  const existing = useLoad(async () => (mediaId ? { ...(await getMediaItem(mediaId)), targets: await getMediaTargets(mediaId) } : null), [mediaId])
  // the guest library (0060) is optional: if it is missing or fails, the editor works as before
  const guest = useLoad(async (): Promise<GuestSetup> => {
    try {
      const tracks = await getGuestTracks()
      const own = mediaId ? await getMediaGuestTracks(mediaId) : { installed: await isGuestLibraryInstalled(), codes: [] }
      return { tracks, ...own }
    } catch {
      return { tracks: [], installed: false, codes: [] }
    }
  }, [mediaId])

  if (scope.loading || hosts.loading || existing.loading || guest.loading) return <SkeletonRows rows={6} />
  if (scope.error) return <ErrorState message={scope.error} onRetry={scope.reload} />
  if (hosts.error) return <ErrorState message={hosts.error} onRetry={hosts.reload} />
  if (existing.error) return <ErrorState message={existing.error} onRetry={existing.reload} />
  if (mediaId && !existing.data?.item) return <ErrorState message="ไม่พบสื่อนี้ หรือคุณไม่ใช่เจ้าของสื่อ" />
  return (
    <MediaForm
      key={`${mediaId ?? 'new'}:${existing.data?.item?.updatedAt ?? ''}`}
      mediaId={mediaId}
      item={existing.data?.item ?? null}
      initialTargets={existing.data?.targets ?? { subjectIds: [], unitIds: [], classroomIds: [] }}
      scope={scope.data!}
      hosts={hosts.data ?? new Set()}
      isAdmin={profile?.role === 'admin'}
      reload={existing.reload}
      guest={guest.data ?? { tracks: [], installed: false, codes: [] }}
    />
  )
}

interface GuestSetup {
  tracks: GuestTrack[]
  installed: boolean
  codes: string[]
}

function MediaForm({ mediaId, item, initialTargets, scope: s, hosts, isAdmin, reload, guest }: {
  mediaId: string | undefined
  item: MediaWithCover | null
  initialTargets: MediaTargets
  scope: MediaScope
  hosts: Set<string>
  isAdmin: boolean
  reload: () => void
  guest: GuestSetup
}) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const [form, setForm] = useState<MediaInput>(() => item
    ? { title: item.title, description: item.description, howToUse: item.howToUse, objectives: item.objectives, category: item.category, url: item.url, displayMode: item.displayMode, audience: item.audience, featured: item.featured }
    : EMPTY)
  const [objectivesText, setObjectivesText] = useState(() => item?.objectives.join('\n') ?? '')
  const [targets, setTargets] = useState<MediaTargets>(initialTargets)
  const [guestCodes, setGuestCodes] = useState<string[]>(guest.codes)
  const [status, setStatus] = useState<MediaStatus>(item?.status ?? 'draft')
  const [coverPath, setCoverPath] = useState<string | null>(item?.coverPath ?? null)
  const [coverPreview, setCoverPreview] = useState<string | null>(item?.coverUrl ?? null)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const fail = (err: unknown, fallback: string) => toast(learningErrorMessage(err, fallback), 'error')
  useEffect(() => () => { if (coverPreview?.startsWith('blob:')) URL.revokeObjectURL(coverPreview) }, [coverPreview])

  const url = useMemo(() => normalizeMediaUrl(form.url), [form.url])
  const embedAllowed = 'host' in url && hosts.has(url.host) && url.host !== window.location.hostname
  /** what is saved: an embed choice falls back to a new tab when the link's site is not on the allowlist */
  const displayMode: DisplayMode = embedAllowed ? form.displayMode : 'external'

  const set = <K extends keyof MediaInput>(k: K, v: MediaInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const toggle = (k: keyof MediaTargets, id: string) => setTargets((t) => ({ ...t, [k]: t[k].includes(id) ? t[k].filter((x) => x !== id) : [...t[k], id] }))

  const pickCover = (file: File | undefined) => {
    if (!file) return
    const c = checkMediaCover(file)
    if ('error' in c) { toast(c.error, 'error'); return }
    setCoverFile(file)
    setCoverPreview(URL.createObjectURL(file))
  }

  /** saves the item, its cover and its targets; returns the id */
  const persist = async (): Promise<string> => {
    const input = { ...form, displayMode, objectives: splitObjectives(objectivesText) }
    if (!input.title.trim()) throw new Error('ใส่ชื่อสื่อก่อนบันทึก')
    if ('error' in url) throw new Error(url.error)
    const saved = await saveMedia(input, mediaId)
    if (coverFile) {
      const path = await uploadMediaCover(coverFile)
      await setMediaCover(saved.id, path)
      setCoverPath(path)
      setCoverFile(null)
    }
    await setMediaTargets(saved.id, targets)
    if (guest.installed) await setMediaGuestTracks(saved.id, guestCodes)
    return saved.id
  }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try { await work() } finally { setBusy(false) }
  }

  const saveDraft = () => run(async () => {
    try {
      const id = await persist()
      toast(status === 'published' ? 'บันทึกการแก้ไขแล้ว (ยังเผยแพร่อยู่)' : 'บันทึกฉบับร่างแล้ว')
      if (!mediaId) navigate(`/teacher/media/${id}`, { replace: true })
      else reload()
    } catch (err) { fail(err, 'บันทึกไม่สำเร็จ') }
  })

  const publish = () => run(async () => {
    const p = publishProblems({ ...form, displayMode, objectives: splitObjectives(objectivesText) }, targets, { canPublishSchool: isAdmin, embedAllowed })
    setProblems(p)
    if (p.length) return
    try {
      const id = await persist()
      await setMediaStatus(id, 'published')
      toast('เผยแพร่แล้ว — นักเรียนที่ได้รับสื่อจะเห็นในเมนู "สื่อการเรียนรู้" และได้รับแจ้งเตือน')
      navigate('/teacher/media')
    } catch (err) { fail(err, 'เผยแพร่ไม่สำเร็จ') }
  })

  const preview = () => run(async () => {
    try {
      const id = await persist()
      navigate(`/teacher/media/${id}/preview`)
    } catch (err) { fail(err, 'บันทึกก่อนดูตัวอย่างไม่สำเร็จ') }
  })

  const changeStatus = (next: MediaStatus, done: string) => run(async () => {
    if (!mediaId) return
    try {
      await setMediaStatus(mediaId, next)
      setStatus(next)
      toast(done)
    } catch (err) { fail(err, 'เปลี่ยนสถานะไม่สำเร็จ') }
  })

  const unitsBySubject = new Map<string, typeof s.units>()
  for (const u of s.units) (unitsBySubject.get(u.subjectId) ?? unitsBySubject.set(u.subjectId, []).get(u.subjectId)!).push(u)

  return (
    <div className="space-y-4" data-testid="teacher-media-editor">
      <Link to="/teacher/media" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"><ChevronLeft className="size-4" aria-hidden="true" />จัดการสื่อการเรียนรู้</Link>
      <h1 className="text-xl font-bold tracking-tight">{mediaId ? 'แก้ไขสื่อการเรียนรู้' : 'เพิ่มสื่อการเรียนรู้'}</h1>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <Card title="ข้อมูลสื่อ">
            <Field label="ชื่อสื่อ" required>
              <Input value={form.title} maxLength={200} onChange={(e) => set('title', e.target.value)} placeholder="เช่น เกมทายคำศัพท์หน่วยที่ 1" data-testid="media-title" />
            </Field>
            <Field label="ลิงก์ของเกมหรือเว็บแอป (https://)" required hint={'host' in url ? `เว็บไซต์: ${url.host}` : form.url ? undefined : 'วางลิงก์ที่ขึ้นต้นด้วย https:// เท่านั้น'}>
              <Input value={form.url} inputMode="url" onChange={(e) => set('url', e.target.value)} placeholder="https://" aria-invalid={Boolean(form.url) && 'error' in url} data-testid="media-url" />
              {form.url && 'error' in url && <p className="mt-1 text-xs text-[var(--sp-error-ink)]" role="alert" data-testid="media-url-error">{url.error}</p>}
            </Field>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">การแสดงผล</legend>
              <Choice name="mode" checked={displayMode === 'external'} onChange={() => set('displayMode', 'external' as DisplayMode)} title="เปิดในแท็บใหม่ (แนะนำ)" detail="ใช้ได้กับทุกเว็บไซต์" testId="mode-external" />
              <Choice name="mode" checked={displayMode === 'embed'} disabled={!embedAllowed} onChange={() => set('displayMode', 'embed' as DisplayMode)} title="แสดงในหน้าเว็บ (ฝัง)"
                detail={embedAllowed ? 'เว็บไซต์นี้อยู่ในรายการที่อนุญาตให้ฝังได้' : `ฝังได้เฉพาะเว็บไซต์ในรายการที่อนุญาต: ${[...hosts].join(', ') || '-'}`} testId="mode-embed" />
            </fieldset>
            <Field label="ประเภทสื่อ">
              <NativeSelect value={form.category} onChange={(e) => set('category', e.target.value as MediaCategory)} data-testid="media-category">
                {MEDIA_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </NativeSelect>
            </Field>
            <Field label="คำอธิบาย">
              <Textarea rows={3} maxLength={4000} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="สื่อนี้ช่วยให้นักเรียนได้เรียนรู้อะไร" />
            </Field>
            <Field label="วิธีใช้งาน / วิธีเล่น">
              <Textarea rows={3} maxLength={4000} value={form.howToUse ?? ''} onChange={(e) => set('howToUse', e.target.value)} placeholder="ขั้นตอนการเล่นหรือการใช้งาน" />
            </Field>
            <Field label="จุดประสงค์การเรียนรู้" hint="หนึ่งข้อต่อหนึ่งบรรทัด">
              <Textarea rows={3} value={objectivesText} onChange={(e) => setObjectivesText(e.target.value)} placeholder={'อธิบายความหมายของคำศัพท์ได้\nนำคำศัพท์ไปใช้ในประโยคได้'} />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} data-testid="media-featured" />
              <span><span className="font-medium">สื่อแนะนำ</span><span className="block text-xs text-muted-foreground">แสดงเป็นสื่อเด่นในหน้าแรกของคลังสื่อนักเรียน</span></span>
            </label>
          </Card>

          <Card title="ภาพปก (16:9)">
            <div className="grid gap-3 sm:grid-cols-[16rem_minmax(0,1fr)] sm:items-center">
              <MediaCover item={{ title: form.title, category: form.category }} url={coverPreview} className="w-full rounded-xl border border-border" />
              <div className="space-y-2 text-sm">
                <p className="text-xs leading-relaxed text-muted-foreground">JPG, PNG หรือ WebP ไม่เกิน 2 MB · ถ้าไม่ใส่ ระบบใช้ภาพปกตามประเภทสื่อ</p>
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { pickCover(e.target.files?.[0]); e.target.value = '' }} data-testid="media-cover-input" />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}><ImagePlus />เลือกภาพปก</Button>
                  {(coverPreview || coverPath) && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setCoverFile(null); setCoverPreview(null); if (mediaId && coverPath) void setMediaCover(mediaId, null).then(() => setCoverPath(null), (e) => fail(e, 'ลบภาพปกไม่สำเร็จ')) }}><Trash2 />ไม่ใช้ภาพปก</Button>
                  )}
                </div>
              </div>
            </div>
          </Card>

          <Card title="ผู้ได้รับสื่อ">
            <fieldset className="space-y-2">
              <legend className="sr-only">ขอบเขตการเผยแพร่</legend>
              {(['classrooms', 'subjects', 'school'] as MediaAudience[]).map((a) => (
                <Choice key={a} name="audience" checked={form.audience === a} disabled={a === 'school' && !isAdmin} onChange={() => set('audience', a)} title={AUDIENCE_LABEL[a]} testId={`audience-${a}`}
                  detail={a === 'classrooms' ? 'เลือกห้องเรียนด้านล่างได้หลายห้อง' : a === 'subjects' ? 'นักเรียนทุกห้องที่เรียนรายวิชาที่เลือก' : isAdmin ? 'นักเรียนที่ได้รับอนุมัติทุกคน' : 'เฉพาะผู้ดูแลระบบ'} />
              ))}
            </fieldset>
            <CheckGroup title="ห้องเรียน" empty="ยังไม่มีห้องเรียนที่คุณดูแลหรือสอน" testId="media-classrooms"
              options={s.classrooms.map((c) => ({ id: c.id, label: c.name, sub: c.viaSubject ? `สอนวิชา ${c.viaSubject}` : 'ห้องที่คุณดูแล' }))}
              selected={targets.classroomIds} onToggle={(id) => toggle('classroomIds', id)} dim={form.audience !== 'classrooms'} />
            <CheckGroup title="รายวิชาที่เกี่ยวข้อง" empty="ยังไม่มีรายวิชาที่คุณสอน" testId="media-subjects"
              options={s.subjects.map((x) => ({ id: x.id, label: x.name, sub: x.code ?? undefined }))}
              selected={targets.subjectIds} onToggle={(id) => toggle('subjectIds', id)} />
            {s.units.length > 0 && (
              <details className="rounded-xl border border-border p-3 text-sm">
                <summary className="cursor-pointer font-medium">หน่วยการเรียนรู้ที่เกี่ยวข้อง ({targets.unitIds.length})</summary>
                <div className="mt-2 space-y-3">
                  {s.subjects.filter((x) => unitsBySubject.has(x.id)).map((x) => (
                    <CheckGroup key={x.id} title={x.name} testId="media-units" options={unitsBySubject.get(x.id)!.map((u) => ({ id: u.id, label: u.title, sub: u.status === 'published' ? undefined : 'ยังไม่เผยแพร่' }))}
                      selected={targets.unitIds} onToggle={(id) => toggle('unitIds', id)} />
                  ))}
                </div>
              </details>
            )}
          </Card>

          <Card title="คลังสื่อแบบเยี่ยมชม">
            <p className="text-xs leading-relaxed text-muted-foreground">
              นักเรียนเปิดดูได้จากหน้าแรก ปุ่ม “เยี่ยมชมคลังสื่อ” โดยเลือกรายวิชาแล้วใส่เลขประจำตัวอย่างเดียว ไม่ต้องใส่รหัสผ่านหรืออีเมล
              สื่อจะแสดงเมื่อเผยแพร่แล้วเท่านั้น
            </p>
            {guest.installed ? (
              <CheckGroup title="แสดงในคลังสื่อของรายวิชา" testId="media-guest-tracks" empty="ยังไม่มีรายวิชาในคลังสื่อแบบเยี่ยมชม"
                options={guest.tracks.map((t) => ({ id: t.code, label: trackLabel(t) }))}
                selected={guestCodes} onToggle={(code) => setGuestCodes((c) => (c.includes(code) ? c.filter((x) => x !== code) : [...c, code]))} />
            ) : (
              <p className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground" data-testid="media-guest-missing">ยังเลือกไม่ได้ เพราะฐานข้อมูลยังไม่ได้ติดตั้งคลังสื่อแบบเยี่ยมชม (0060)</p>
            )}
          </Card>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start" aria-label="การเผยแพร่">
          <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center gap-2"><p className="flex-1 text-sm font-semibold">สถานะ</p><Pill tone={STATUS_TONE[status]}>{MEDIA_STATUS_LABEL[status]}</Pill></div>
            {item && <p className="text-xs text-muted-foreground">แก้ไขล่าสุด {thaiDate(item.updatedAt)}{item.publishedAt ? ` · เผยแพร่ ${thaiDate(item.publishedAt)}` : ''}</p>}
            {problems.length > 0 && (
              <ul className="space-y-1 rounded-xl bg-[color-mix(in_oklab,var(--sp-error)_10%,transparent)] p-3 text-xs text-[var(--sp-error-ink)]" role="alert" data-testid="media-problems">
                {problems.map((p) => <li key={p}>• {p}</li>)}
              </ul>
            )}
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void saveDraft()} data-testid="media-save"><Save />{status === 'published' ? 'บันทึกการแก้ไข' : 'บันทึกฉบับร่าง'}</Button>
            <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void preview()} data-testid="media-preview"><Eye />ดูตัวอย่างในมุมมองนักเรียน</Button>
            {status !== 'published' && status !== 'archived' && <Button type="button" className="w-full" disabled={busy} onClick={() => void publish()} data-testid="media-publish"><Send />เผยแพร่</Button>}
            {status === 'published' && <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void changeStatus('hidden', 'ยกเลิกการเผยแพร่แล้ว — นักเรียนจะไม่เห็นสื่อนี้')} data-testid="media-hide"><EyeOff />ยกเลิกการเผยแพร่ (ซ่อน)</Button>}
            {mediaId && status !== 'archived' && <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => setConfirmArchive(true)}><Archive />เก็บถาวร</Button>}
            {status === 'archived' && <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={() => void changeStatus('draft', 'กู้คืนเป็นฉบับร่างแล้ว')}><ArchiveRestore />กู้คืนเป็นฉบับร่าง</Button>}
          </div>
          <p className={cn('flex gap-1.5 rounded-2xl border border-border bg-card p-3 text-xs leading-relaxed text-muted-foreground')}>
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            ระบบไม่ส่งข้อมูลบัญชีหรือข้อมูลนักเรียนไปยังเว็บไซต์ภายนอก และไม่นำผลการเล่นมารวมกับคะแนนจริง ควรเลือกเว็บไซต์ที่ไม่บังคับให้นักเรียนสมัครสมาชิกหรือกรอกข้อมูลส่วนตัว
          </p>
        </aside>
      </div>

      <ConfirmDialog open={confirmArchive} onOpenChange={setConfirmArchive} title="เก็บสื่อนี้ถาวร?" confirmLabel="เก็บถาวร"
        description={'นักเรียนจะไม่เห็นสื่อนี้อีก แต่ข้อมูลและสถิติการเปิดยังอยู่ครบ\nกู้คืนได้ภายหลังจากรายการ "เก็บถาวร"'}
        onConfirm={async () => { await changeStatus('archived', 'เก็บถาวรแล้ว'); setConfirmArchive(false) }} />
    </div>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5" aria-label={title}>
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{label}{required && <span className="text-[var(--sp-error-ink)]"> *</span>}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{hint}</span>}
    </label>
  )
}

function Choice({ name, checked, disabled, onChange, title, detail, testId }: { name: string; checked: boolean; disabled?: boolean; onChange: () => void; title: string; detail?: string; testId?: string }) {
  return (
    <label className={cn('flex items-start gap-2 rounded-xl border p-3 text-sm', checked ? 'border-primary bg-primary-light/50' : 'border-border', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted/40')}>
      <input type="radio" name={name} className="mt-1 size-4 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={onChange} data-testid={testId} />
      <span className="min-w-0"><span className="font-medium">{title}</span>{detail && <span className="block text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{detail}</span>}</span>
    </label>
  )
}

function CheckGroup({ title, options, selected, onToggle, empty, dim, testId }: {
  title: string; options: { id: string; label: string; sub?: string }[]; selected: string[]; onToggle: (id: string) => void; empty?: string; dim?: boolean; testId?: string
}) {
  return (
    <fieldset className={cn('space-y-1.5', dim && 'opacity-70')} data-testid={testId}>
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      {options.length === 0 ? <p className="text-xs text-muted-foreground">{empty}</p> : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {options.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border px-2.5 py-2 text-sm hover:bg-muted/40">
              <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={selected.includes(o.id)} onChange={() => onToggle(o.id)} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}{o.sub && <span className="block text-xs text-muted-foreground">{o.sub}</span>}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}
