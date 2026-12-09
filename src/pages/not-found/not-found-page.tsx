import { Compass } from 'lucide-react'
import { Link } from 'react-router-dom'

/**
 * Any address the app does not know. Before this page existed such addresses were silently sent to
 * /teacher/dashboard; "/" still decides where each signed-in user belongs (teacher, student, or the
 * role choice when signed out), so the button goes there.
 */
export function NotFoundPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground" data-testid="not-found">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Compass className="size-6" /></span>
      <h1 className="text-xl font-semibold">ไม่พบหน้าที่ต้องการ (404)</h1>
      <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">ลิงก์อาจพิมพ์ผิด หรือหน้านี้ถูกย้ายไปแล้ว</p>
      <Link to="/" className="inline-flex min-h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">กลับหน้าหลัก</Link>
    </main>
  )
}
