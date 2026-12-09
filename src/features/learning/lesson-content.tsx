import { useEffect, useState } from 'react'
import { ClipboardList, Download, ExternalLink, FileText, ImageIcon, Link2, Presentation, Video } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { toFriendlyErrorMessage } from '@/lib/errors'
import { getLearningFileUrl } from '@/services/learning-content-service'

import { BLOCK_LABEL, parseTextBlock, safeHttpsUrl, videoEmbed, type LearningBlock } from './model'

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
      {blocks.map((b) => <BlockView key={b.id} block={b} resolveAssignment={resolveAssignment} />)}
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
    case 'video_url': {
      const embed = videoEmbed(block.url)
      return (
        <section data-block="video">
          <BlockTitle block={block} icon={Video} />
          {embed ? (
            <div className="aspect-video overflow-hidden rounded-2xl border border-border bg-black">
              <iframe
                src={embed.src}
                title={block.title || BLOCK_LABEL[block.kind]}
                className="size-full"
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                allow="encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
          ) : (
            <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">ลิงก์วิดีโอนี้เปิดในหน้านี้ไม่ได้</p>
          )}
        </section>
      )
    }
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
  const icon = block.kind === 'presentation' ? Presentation : FileText
  const external = safeHttpsUrl(block.url)
  const open = async (download: boolean) => {
    if (!block.filePath) return
    setBusy(true)
    try {
      const url = await getLearningFileUrl(block.filePath, download ? (block.fileName ?? undefined) : undefined)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toast(toFriendlyErrorMessage(err, 'เปิดไฟล์ไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }
  const sub = [BLOCK_LABEL[block.kind], block.fileName, kb(block.fileSize)].filter(Boolean).join(' · ')
  return (
    <ResourceRow icon={icon} title={block.title || block.fileName || BLOCK_LABEL[block.kind]} sub={external ? `${BLOCK_LABEL[block.kind]} · ${new URL(external).hostname}` : sub}>
      {external ? (
        <Button asChild size="sm" variant="outline"><a href={external} target="_blank" rel="noopener noreferrer"><ExternalLink />เปิด</a></Button>
      ) : (
        <>
          {block.kind === 'pdf' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void open(false)}><ExternalLink />เปิดอ่าน</Button>}
          <Button type="button" size="sm" disabled={busy} onClick={() => void open(true)}><Download />ดาวน์โหลด</Button>
        </>
      )}
    </ResourceRow>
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
