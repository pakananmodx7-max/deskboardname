import { useEffect, useState } from 'react'
import { ClipboardList, Download, ExternalLink, Eye, EyeOff, FileText, ImageIcon, Link2, Loader2, Play, Presentation, Video } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { getLearningFileUrl } from '@/services/learning-content-service'

import { BLOCK_LABEL, drivePreviewSrc, parseTextBlock, playSrc, safeHttpsUrl, VIDEO_PROVIDER_LABEL, videoEmbed, type LearningBlock } from './model'

/**
 * Renders a lesson's blocks — the same component for the student's lesson page and the teacher's
 * "ดูตัวอย่างในมุมมองนักเรียน", so the preview is exactly what students get.
 *
 * Safety: text is rendered as React text (never HTML); a video iframe's src is always rebuilt from
 * a validated id on an allowed player host (videoEmbed), never the URL the teacher typed; links
 * open only when they are https; files open through a short-lived signed URL that storage RLS
 * checks for the signed-in user.
 */

export interface AssignmentRef { title: string; href: string | null; sub?: string }

export function LessonContent({ blocks, resolveAssignment }: { blocks: LearningBlock[]; resolveAssignment: (id: string) => AssignmentRef | null }) {
  if (!blocks.length) return <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">บทเรียนนี้ยังไม่มีเนื้อหา</p>
  return (
    <div className="space-y-5" data-testid="lesson-content">
      {blocks.map((b) => <div key={b.id} id={`block-${b.id}`} className="scroll-mt-4"><BlockView block={b} resolveAssignment={resolveAssignment} /></div>)}
    </div>
  )
}

function BlockTitle({ block, icon: Icon }: { block: LearningBlock; icon: typeof Video }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground">
      <Icon className="size-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 break-words">{block.title || BLOCK_LABEL[block.kind]}</span>
    </div>
  )
}

function BlockView({ block, resolveAssignment }: { block: LearningBlock; resolveAssignment: (id: string) => AssignmentRef | null }) {
  switch (block.kind) {
    case 'text':
      return (
        <section className="space-y-3 text-[15px] leading-[1.8] text-foreground" data-block="text">
          {block.title && <h3 className="text-base font-semibold">{block.title}</h3>}
          {parseTextBlock(block.body ?? '').map((part, i) =>
            part.type === 'h' ? <h4 key={i} className="pt-1 font-semibold">{part.text}</h4>
              : part.type === 'ul' ? <ul key={i} className="list-disc space-y-1 pl-6">{part.items.map((it, j) => <li key={j}>{it}</li>)}</ul>
              : <p key={i} className="whitespace-pre-line">{part.text}</p>)}
        </section>
      )
    case 'youtube':
    case 'video_url':
      return <VideoBlock block={block} />
    case 'image':
      return <ImageBlock block={block} />
    case 'pdf':
    case 'presentation':
    case 'document':
      return <FileBlock block={block} />
    case 'link': {
      const url = safeHttpsUrl(block.url)
      return (
        <ResourceRow icon={Link2} title={block.title || 'ลิงก์ภายนอก'} sub={url ? new URL(url).hostname : 'ลิงก์ใช้ไม่ได้'}>
          {url && <Button asChild size="sm" variant="outline"><a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink />เปิดลิงก์</a></Button>}
        </ResourceRow>
      )
    }
    case 'assignment': {
      const ref = block.assignmentId ? resolveAssignment(block.assignmentId) : null
      if (!ref) return <ResourceRow icon={ClipboardList} title={block.title || 'งานที่เชื่อมไว้'} sub="งานนี้ไม่ได้มอบหมายให้ห้องของเธอ หรือถูกนำออกแล้ว" />
      return (
        <ResourceRow icon={ClipboardList} title={block.title || ref.title} sub={ref.sub ?? 'งานจากระบบงานเดิม'}>
          {ref.href && <Button asChild size="sm"><Link to={ref.href}>ไปที่งาน</Link></Button>}
        </ResourceRow>
      )
    }
  }
}

function ResourceRow({ icon: Icon, title, sub, children }: { icon: typeof Video; title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4" data-block="resource">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary" aria-hidden><Icon className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium leading-snug">{title}</p>
        {sub && <p className="text-xs leading-relaxed text-muted-foreground">{sub}</p>}
      </div>
      {children && <div className="flex shrink-0 gap-2">{children}</div>}
    </section>
  )
}

const kb = (n: number | null) => (n == null ? '' : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function FileBlock({ block }: { block: LearningBlock }) {
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const icon = block.kind === 'presentation' ? Presentation : FileText
  const external = safeHttpsUrl(block.url)
  // a PDF in our private bucket previews from a 5-minute signed URL; a PDF on Google Drive previews
  // in Drive's own viewer; Office files are download-only (never sent to a third-party viewer)
  const drive = block.kind === 'pdf' ? drivePreviewSrc(external) : null
  const canPreview = block.kind === 'pdf' && (!!block.filePath || !!drive)
  const open = async (download: boolean) => {
    if (!block.filePath) return
    setBusy(true)
    try {
      const url = await getLearningFileUrl(block.filePath, download ? (block.fileName ?? undefined) : undefined)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toast(learningErrorMessage(err, 'เปิดไฟล์ไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }
  const togglePreview = async () => {
    if (preview) { setPreview(null); return }
    if (drive) { setPreview(drive); return }
    if (!block.filePath) return
    setBusy(true)
    try {
      setPreview(await getLearningFileUrl(block.filePath))
    } catch (err) {
      toast(learningErrorMessage(err, 'เปิดตัวอย่างไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }
  const sub = [BLOCK_LABEL[block.kind], block.fileName, kb(block.fileSize)].filter(Boolean).join(' · ')
  return (
    <div className="space-y-2">
      <ResourceRow icon={icon} title={block.title || block.fileName || BLOCK_LABEL[block.kind]} sub={external ? `${BLOCK_LABEL[block.kind]} · ${new URL(external).hostname}` : sub}>
        {canPreview && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void togglePreview()} aria-expanded={!!preview} data-testid="pdf-preview-toggle">
            {preview ? <EyeOff /> : <Eye />}{preview ? 'ปิดตัวอย่าง' : 'ดูตัวอย่าง'}
          </Button>
        )}
        {external ? (
          <Button asChild size="sm" variant="outline"><a href={external} target="_blank" rel="noopener noreferrer"><ExternalLink />เปิด</a></Button>
        ) : (
          <Button type="button" size="sm" disabled={busy} onClick={() => void open(true)}><Download />ดาวน์โหลด</Button>
        )}
      </ResourceRow>
      {preview && (
        <div className="overflow-hidden rounded-2xl border border-border bg-muted" data-testid="pdf-preview">
          {drive ? (
            <iframe src={preview} title={`ตัวอย่าง ${block.title || 'PDF'}`} className="h-[70vh] w-full" sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="strict-origin-when-cross-origin" />
          ) : (
            <object data={preview} type="application/pdf" className="h-[70vh] w-full" aria-label={`ตัวอย่าง ${block.title || 'PDF'}`}>
              <p className="p-6 text-center text-sm text-muted-foreground">เบราว์เซอร์นี้แสดงตัวอย่าง PDF ไม่ได้ — กด "ดาวน์โหลด" เพื่อเปิดไฟล์</p>
            </object>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A video placeholder: nothing from the video host loads until the student presses play, so a
 * lesson with several clips (or the library) never loads every player at once and nothing plays
 * by itself. Fullscreen, speed and quality are the provider's own player controls. The page cannot
 * see how much of a clip was watched, so it never claims a clip was watched.
 */
function VideoBlock({ block }: { block: LearningBlock }) {
  const embed = videoEmbed(block.url)
  const [playing, setPlaying] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)
  const external = safeHttpsUrl(block.url)
  useEffect(() => {
    if (!playing || loaded) return
    const t = setTimeout(() => setSlow(true), 12000)
    return () => clearTimeout(t)
  }, [playing, loaded])
  const title = block.title || BLOCK_LABEL[block.kind]
  return (
    <section data-block="video">
      <BlockTitle block={block} icon={Video} />
      {!embed ? (
        <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground" data-testid="video-unsupported">
          วิดีโอนี้เปิดในหน้านี้ไม่ได้ (รองรับ YouTube, Google Drive และ Vimeo){external && <> — <a className="font-medium text-primary underline underline-offset-2" href={external} target="_blank" rel="noopener noreferrer">เปิดลิงก์ในแท็บใหม่</a></>}
        </div>
      ) : !playing ? (
        <button type="button" onClick={() => setPlaying(true)} className="group relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-border bg-[#172b25] text-white [.student-portal_&]:bg-[#0f2547] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/50" aria-label={`เล่นวิดีโอ ${title}`} data-testid="video-play">
          <span className="flex size-16 items-center justify-center rounded-full bg-white/15 transition group-hover:scale-105 group-hover:bg-white/25"><Play className="size-8 translate-x-0.5" aria-hidden /></span>
          <span className="max-w-[85%] break-words px-4 text-center text-sm font-medium leading-snug">{title}</span>
          <span className="text-xs text-white/70">{VIDEO_PROVIDER_LABEL[embed.provider]} · กดเพื่อเล่น</span>
        </button>
      ) : (
        <div className="relative aspect-video overflow-hidden rounded-2xl border border-border bg-black" data-testid="video-player">
          {!loaded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-white/80" role="status">
              <Loader2 className="size-6 animate-spin" aria-hidden />กำลังโหลดวิดีโอ…
              {slow && <span className="px-6 text-center text-xs text-white/70" data-testid="video-slow">โหลดนานกว่าปกติ ตรวจอินเทอร์เน็ต หรือ{external ? <a className="underline" href={external} target="_blank" rel="noopener noreferrer"> เปิดใน {VIDEO_PROVIDER_LABEL[embed.provider]}</a> : ' ลองใหม่ภายหลัง'}</span>}
            </div>
          )}
          <iframe
            src={playSrc(embed)}
            title={title}
            className="relative size-full"
            onLoad={() => setLoaded(true)}
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </div>
      )}
    </section>
  )
}

function ImageBlock({ block }: { block: LearningBlock }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    if (block.filePath) getLearningFileUrl(block.filePath).then((u) => live && setSrc(u), () => live && setFailed(true))
    return () => { live = false }
  }, [block.filePath])
  return (
    <figure data-block="image">
      {src ? <img src={src} alt={block.title ?? ''} className="max-h-[70vh] w-full rounded-2xl border border-border object-contain" loading="lazy" />
        : <div className="flex aspect-video items-center justify-center rounded-2xl border border-border bg-muted text-sm text-muted-foreground"><ImageIcon className="mr-2 size-4" aria-hidden />{failed ? 'โหลดรูปไม่สำเร็จ' : 'กำลังโหลดรูป…'}</div>}
      {block.title && <figcaption className="mt-2 text-sm text-muted-foreground">{block.title}</figcaption>}
    </figure>
  )
}
