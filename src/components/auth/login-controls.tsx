import { CircleAlert, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/**
 * Controls shared by the teacher (/login) and student (/student/login)
 * sign-in forms. Sized for phones: every target is at least 44px tall, and
 * the inputs use 16px text because iOS Safari zooms the page in when a
 * focused input is smaller than that.
 */

const CONTROL = 'h-12 rounded-[0.75rem] text-base'

const ROLES = [
  { role: 'student', to: '/student/login', label: 'นักเรียน' },
  { role: 'teacher', to: '/login', label: 'คุณครู' },
] as const

/** Which sign-in page this is, and the way to the other one. Two links (each
 * role has its own route), not ARIA tabs. */
export function LoginRoleSwitch({ current }: { current: 'teacher' | 'student' }) {
  return (
    <nav aria-label="ประเภทผู้ใช้งาน" className="grid grid-cols-2 gap-1 rounded-[1rem] bg-muted p-1">
      {ROLES.map(({ role, to, label }) => {
        const active = role === current
        return (
          <Link
            key={role}
            to={to}
            replace
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex h-11 items-center justify-center rounded-[0.75rem] text-base font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary',
              active ? 'bg-card font-semibold text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground active:bg-card/60',
            )}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}

export function LoginError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-[0.75rem] border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-base leading-relaxed text-destructive">
      <CircleAlert aria-hidden="true" className="mt-1 size-5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

export function LoginField({ id, label, className, ...props }: ComponentProps<'input'> & { id: string; label: string }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="block text-base leading-normal">{label}</Label>
      <Input id={id} className={cn(CONTROL, className)} {...props} />
    </div>
  )
}

/** Password field with a show / hide button, so a typo can be seen on a phone keyboard. */
export function LoginPasswordField({ id, label, ...props }: Omit<ComponentProps<'input'>, 'type'> & { id: string; label: string }) {
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOff : Eye
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="block text-base leading-normal">{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn(CONTROL, 'pr-13')}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-[0.75rem] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Icon aria-hidden="true" className="size-5" />
        </button>
      </div>
    </div>
  )
}

/** While submitting it keeps full strength with a spinner: busy, not unavailable. */
export function LoginSubmit({ submitting }: { submitting: boolean }) {
  return (
    <Button
      type="submit"
      disabled={submitting}
      aria-busy={submitting}
      className={cn(CONTROL, 'w-full font-semibold disabled:opacity-100 [&_svg]:size-5')}
    >
      {submitting && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
    </Button>
  )
}
