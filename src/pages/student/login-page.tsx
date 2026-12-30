import { useState, type FormEvent } from 'react'
import { Library } from 'lucide-react'
import { useStudentTheme } from '@/features/student-portal-v2/use-student-theme'
import { Link, useNavigate } from 'react-router-dom'

import { AuthShell } from '@/components/auth/auth-shell'
import { LoginError, LoginField, LoginPasswordField, LoginRoleSwitch, LoginSubmit } from '@/components/auth/login-controls'
import { Button } from '@/components/ui/button'
import { ClassPlayButton } from '@/features/classplay/classplay-link'
import { LoginBackground, LoginCredit } from '@/features/login-decoration/login-decoration'
import { useAuth } from '@/lib/auth-context'
import { toFriendlyErrorMessage } from '@/lib/errors'
import { deriveMyLinkStatus, getMyLinkRequests, getMyRole } from '@/services/student-link-service'

/**
 * Separate from /login on purpose — a teacher and a student sign in
 * against the exact same Supabase Auth (email+password), but this page
 * routes them somewhere completely different afterward. Right after
 * signIn() resolves, this checks the account's role directly (rather
 * than waiting on AuthProvider's own async profile fetch, which could
 * still be in flight) so a non-student account is rejected and signed
 * back out immediately, before ever reaching a student-only page.
 */
export function StudentLoginPage() {
  useStudentTheme()
  const { signIn, signOut } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await signIn(email.trim(), password)

      const role = await getMyRole()
      if (role !== 'student') {
        await signOut()
        setError('บัญชีนี้ไม่ใช่บัญชีนักเรียน กรุณาเข้าสู่ระบบที่หน้าสำหรับคุณครูแทน')
        return
      }

      const requests = await getMyLinkRequests()
      const linkStatus = deriveMyLinkStatus(requests)
      navigate(linkStatus.status === 'none' ? '/student/link-account' : '/student/pending', { replace: true })
    } catch (err) {
      setError(toFriendlyErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      className="student-portal"
      cardTop={<LoginRoleSwitch current="student" />}
      title="เข้าสู่ระบบนักเรียน"
      background={<LoginBackground />}
      footer={
        <div className="space-y-1">
          <p>
            ยังไม่มีบัญชี?{' '}
            <Link to="/student/signup" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
              สมัครใช้งาน
            </Link>
          </p>
          <LoginCredit />
        </div>
      }
    >
      <form className="space-y-3" onSubmit={handleSubmit}>
        {error && <LoginError>{error}</LoginError>}

        <LoginField
          id="student-login-email"
          label="อีเมล"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <div>
          <LoginPasswordField
            id="student-login-password"
            label="รหัสผ่าน"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="flex justify-end">
            <Link to="/student/forgot-password" className="inline-flex min-h-11 items-center text-base font-medium text-primary hover:underline">
              ลืมรหัสผ่าน?
            </Link>
          </div>
        </div>

        <LoginSubmit submitting={submitting} />
      </form>

      {/* คลังสื่อแบบเยี่ยมชม (0060): no account needed, only the student number */}
      <div className="mt-4 space-y-2 border-t border-border pt-4">
        <p className="text-base text-muted-foreground">ไม่ต้องใช้บัญชี ใช้เลขประจำตัวนักเรียน</p>
        <div className="grid gap-2 min-[360px]:grid-cols-2">
          <Button asChild variant="outline" className="h-12 w-full px-2 text-base">
            <Link to="/visit" data-testid="student-login-visit">
              <Library />เยี่ยมชมคลังสื่อ
            </Link>
          </Button>
          <ClassPlayButton className="h-12 px-2 text-base" />
        </div>
      </div>
    </AuthShell>
  )
}
