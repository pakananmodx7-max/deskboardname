import { KeyRound, LogOut, School, UserRound } from 'lucide-react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'

import { AvatarUploadButton } from '@/components/layout/avatar-upload-button'
import { Button } from '@/components/ui/button'
import { PageHeader, Section } from '@/features/student-portal-v2/ui'
import type { StudentShellContext } from '@/layouts/student-layout'
import { useAuth } from '@/lib/auth-context'

/**
 * Student Portal V2 — โปรไฟล์. What the school's records say about the student (read-only: the
 * teacher keeps the roster), the account's sign-in email, the profile picture (the existing avatar
 * upload, own file only) and the existing password-reset flow.
 */
function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-border py-2.5 last:border-0">
      <dt className="w-32 shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm font-medium break-words">{value || '-'}</dd>
    </div>
  )
}

export function StudentProfilePage() {
  const { profile, classroom, onAvatarChanged } = useOutletContext<StudentShellContext>()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="space-y-5" data-testid="student-profile">
      <PageHeader icon={UserRound} title="โปรไฟล์" description="ข้อมูลของฉันตามทะเบียนของโรงเรียน" />
      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
        <AvatarUploadButton avatarPath={profile.avatarPath} firstName={profile.firstName} onChanged={onAvatarChanged} className="size-16" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold leading-snug">{profile.firstName} {profile.lastName}</p>
          <p className="text-sm text-muted-foreground">{profile.nickname ? `ชื่อเล่น ${profile.nickname} · ` : ''}กดที่รูปเพื่อเปลี่ยนรูปโปรไฟล์</p>
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="ข้อมูลนักเรียน" icon={School}>
          <dl>
            <Row label="รหัสนักเรียน" value={profile.studentCode} />
            <Row label="เลขที่" value={profile.number ? String(profile.number) : null} />
            <Row label="ห้องเรียน" value={classroom?.name} />
            <Row label="ระดับชั้น" value={classroom?.gradeLevel} />
            <Row label="ภาคเรียน" value={[classroom?.semester, classroom?.academicYear].filter(Boolean).join(' / ')} />
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">ข้อมูลนี้ครูเป็นผู้ดูแล หากไม่ถูกต้อง แจ้งครูประจำชั้นได้</p>
        </Section>
        <Section title="บัญชีผู้ใช้" icon={KeyRound}>
          <dl><Row label="อีเมลที่ใช้เข้าระบบ" value={user?.email} /></dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm"><Link to="/student/forgot-password"><KeyRound />เปลี่ยนรหัสผ่าน</Link></Button>
            <Button type="button" variant="outline" size="sm" onClick={async () => { await signOut(); navigate('/student/login', { replace: true }) }}><LogOut />ออกจากระบบ</Button>
          </div>
        </Section>
      </div>
    </div>
  )
}
