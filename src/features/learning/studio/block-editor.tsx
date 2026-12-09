import { useState } from 'react'
import { Upload } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { learningErrorMessage } from '@/features/learning/errors'
import { uploadLearningFile, type BlockInput, type SubjectAssignmentRef } from '@/services/learning-content-service'

import { BLOCK_LABEL, checkBlockUrl, VIDEO_UPLOADS_ENABLED, type BlockKind, type LearningBlock } from '../model'

/** the kinds a teacher can add, in menu order; "uploaded video" is listed but stays off (feature flag) */
export const ADDABLE_KINDS: BlockKind[] = ['text', 'youtube', 'video_url', 'pdf', 'image', 'presentation', 'document', 'link', 'assignment']

const FILE_KINDS = new Set<BlockKind>(['pdf', 'image', 'presentation', 'document'])
const URL_OPTIONAL = new Set<BlockKind>(['pdf', 'presentation', 'document'])

/**
 * Add / edit one content block. Checks the input the way the database will (https only, YouTube or
 * approved video hosts only, file type and size) before saving, so the teacher sees a clear message
 * rather than a database refusal.
 */
export function BlockEditor({ kind, subjectId, initial, assignments, classroomName, onSave, onCancel }: {
  kind: BlockKind
  subjectId: string
  initial?: LearningBlock
  assignments: SubjectAssignmentRef[]
  classroomName: (id: string) => string
  onSave: (input: BlockInput) => Promise<void>
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [file, setFile] = useState<{ path: string; name: string; mime: string; size: number } | null>(
    initial?.filePath ? { path: initial.filePath, name: initial.fileName ?? 'ไฟล์', mime: initial.mimeType ?? '', size: initial.fileSize ?? 0 } : null)
  const [source, setSource] = useState<'file' | 'url'>(initial?.url && URL_OPTIONAL.has(kind) ? 'url' : 'file')
  const [assignmentId, setAssignmentId] = useState(initial?.assignmentId ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const upload = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    setError(null)
    try {
      setFile(await uploadLearningFile(subjectId, f, kind as 'pdf' | 'image' | 'presentation' | 'document'))
      if (!title.trim()) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 200))
    } catch (err) {
      setError(learningErrorMessage(err, 'อัปโหลดไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    setError(null)
    const input: BlockInput = { kind, title: title.trim() || null }
    if (kind === 'text') {
      if (!body.trim()) return setError('พิมพ์ข้อความก่อน')
      input.body = body
    } else if (kind === 'assignment') {
      if (!assignmentId) return setError('เลือกงานที่จะเชื่อม')
      input.assignmentId = assignmentId
    } else if (FILE_KINDS.has(kind) && (kind === 'image' || source === 'file')) {
      if (!file) return setError('เลือกไฟล์ก่อน')
      Object.assign(input, { filePath: file.path, fileName: file.name, mimeType: file.mime, fileSize: file.size })
    } else {
      const r = checkBlockUrl(kind, url)
      if ('error' in r) return setError(r.error)
      input.url = r.url
    }
    setBusy(true)
    try {
      await onSave(input)
    } catch (err) {
      setError(learningErrorMessage(err, 'บันทึกไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }

  const id = (s: string) => `blk-${initial?.id ?? 'new'}-${s}`
  return (
    <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary-light/30 p-4" data-testid="block-editor">
      <p className="text-sm font-semibold">{initial ? 'แก้ไข' : 'เพิ่ม'}{BLOCK_LABEL[kind]}</p>
      <div className="space-y-1.5">
        <Label htmlFor={id('title')}>{kind === 'image' ? 'คำบรรยายรูป' : 'หัวข้อ'} <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span></Label>
        <Input id={id('title')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-testid="block-title" />
      </div>

      {kind === 'text' && (
        <div className="space-y-1.5">
          <Label htmlFor={id('body')}>ข้อความ</Label>
          <Textarea id={id('body')} value={body} maxLength={20000} rows={8} onChange={(e) => setBody(e.target.value)} data-testid="block-body" />
          <p className="text-xs text-muted-foreground">ขึ้นบรรทัดว่างเพื่อแบ่งย่อหน้า · ขึ้นต้นบรรทัดด้วย "- " เพื่อทำรายการ · "## " เพื่อทำหัวข้อย่อย</p>
        </div>
      )}

      {URL_OPTIONAL.has(kind) && (
        <div role="radiogroup" aria-label="แหล่งไฟล์" className="flex gap-2 text-sm">
          {(['file', 'url'] as const).map((s) => (
            <label key={s} className="flex items-center gap-1.5"><input type="radio" name={id('src')} checked={source === s} onChange={() => setSource(s)} />{s === 'file' ? 'อัปโหลดไฟล์' : 'ลิงก์ (เช่น Google Drive)'}</label>
          ))}
        </div>
      )}

      {FILE_KINDS.has(kind) && (kind === 'image' || source === 'file') && (
        <div className="space-y-1.5">
          <Label htmlFor={id('file')}>ไฟล์ <span className="font-normal text-muted-foreground">(ไม่เกิน 25 MB)</span></Label>
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-border bg-card px-3 py-3 text-sm hover:border-primary/40">
            <Upload className="size-4 text-primary" aria-hidden />
            <span className="min-w-0 flex-1 truncate" title={file?.name}>{busy ? 'กำลังอัปโหลด…' : file ? file.name : 'เลือกไฟล์'}</span>
            <input id={id('file')} type="file" className="sr-only" data-testid="block-file"
              accept={kind === 'image' ? '.jpg,.jpeg,.png,.webp' : kind === 'pdf' ? '.pdf' : kind === 'presentation' ? '.pptx,.ppt,.pdf' : '.pdf,.docx,.doc,.xlsx,.pptx'}
              onChange={(e) => void upload(e.target.files?.[0])} />
          </label>
        </div>
      )}

      {(kind === 'youtube' || kind === 'video_url' || kind === 'link' || (URL_OPTIONAL.has(kind) && source === 'url')) && (
        <div className="space-y-1.5">
          <Label htmlFor={id('url')}>ลิงก์</Label>
          <Input id={id('url')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={kind === 'youtube' ? 'https://www.youtube.com/watch?v=…' : kind === 'video_url' ? 'https://drive.google.com/file/d/… หรือ https://vimeo.com/…' : 'https://'} inputMode="url" data-testid="block-url" />
          {kind === 'video_url' && <p className="text-xs text-muted-foreground">รองรับวิดีโอจาก Google Drive (ไฟล์ที่แชร์แล้ว) และ Vimeo</p>}
        </div>
      )}

      {kind === 'assignment' && (
        <div className="space-y-1.5">
          <Label htmlFor={id('asg')}>งานจากระบบงานเดิม</Label>
          <NativeSelect id={id('asg')} value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)} data-testid="block-assignment">
            <option value="">เลือกงาน</option>
            {assignments.map((a) => <option key={a.id} value={a.id}>{a.title} · {classroomName(a.classroomId)}</option>)}
          </NativeSelect>
          <p className="text-xs text-muted-foreground">งานเป็นของห้องที่สั่ง นักเรียนห้องอื่นจะไม่เห็นงานนี้ในบทเรียน</p>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={busy}>ยกเลิก</Button>
        <Button type="button" size="sm" onClick={() => void save()} disabled={busy} data-testid="block-save">บันทึก</Button>
      </div>
    </div>
  )
}

/** The "เพิ่มเนื้อหา" picker. Uploaded video is visible but switched off until it is approved. */
export function AddBlockMenu({ onPick }: { onPick: (kind: BlockKind) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="add-block-menu">
      {ADDABLE_KINDS.map((k) => (
        <Button key={k} type="button" size="sm" variant="outline" onClick={() => onPick(k)} data-testid={`add-block-${k}`}>{BLOCK_LABEL[k]}</Button>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={!VIDEO_UPLOADS_ENABLED} title="ยังไม่เปิดใช้: การเก็บไฟล์วิดีโอต้องประเมินพื้นที่และค่าใช้จ่ายก่อน ใช้คลิป YouTube หรือลิงก์วิดีโอแทน">
        อัปโหลดวิดีโอ (ยังไม่เปิดใช้)
      </Button>
    </div>
  )
}
