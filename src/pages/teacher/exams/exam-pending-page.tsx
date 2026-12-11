import { Hourglass } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { activeStudioKey, STUDIO_BASE, studioNav } from '@/features/exam-studio/studio-nav'

/** A tool that belongs to a later phase: says so plainly instead of showing an empty or fake screen. */
export function ExamPendingPage() {
  const { pathname } = useLocation()
  const item = studioNav.find((i) => i.key === activeStudioKey(pathname))
  return (
    <section className="rounded-2xl border border-dashed border-border bg-card p-6 text-center sm:p-10" data-testid="exam-pending">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Hourglass className="size-6" /></span>
      <h1 className="mt-3 text-lg font-semibold">{item?.label ?? 'เครื่องมือนี้'} ยังไม่เปิดใช้งาน</h1>
      <p className="mx-auto mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">{item?.summary}</p>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
        ส่วนนี้อยู่ในแผนพัฒนาระยะ {item?.phase} ตอนนี้ใช้งานได้แล้วคือการสร้างและจัดการรายการสอบ
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button asChild><Link to={`${STUDIO_BASE}/list`}>ไปที่รายการสอบ</Link></Button>
        <Button asChild variant="outline"><Link to={STUDIO_BASE}>กลับภาพรวม</Link></Button>
      </div>
    </section>
  )
}
