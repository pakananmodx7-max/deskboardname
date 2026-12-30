import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'

import { AuthShell } from '@/components/auth/auth-shell'
import { LoginError, LoginField, LoginPasswordField, LoginRoleSwitch, LoginSubmit } from '@/components/auth/login-controls'
import { ClassPlayButton } from '@/features/classplay/classplay-link'
import { LoginBackground, LoginCredit } from '@/features/login-decoration/login-decoration'
import { STUDENT_THEME_CLASS } from '@/features/student-portal-v2/use-student-theme'
import { useAuth } from '@/lib/auth-context'
import { dataMode } from '@/lib/data-mode'
import { ENABLE_TEACHER_REGISTRATION, TEACHER_REGISTRATION_DISABLED_MESSAGE } from '@/lib/feature-flags'
import { toFriendlyErrorMessage } from '@/lib/errors'

export function LoginPage() {
  const { user, signIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (dataMode === 'demo' || user) {
    return <Navigate to="/teacher/dashboard" replace />
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await signIn(email.trim(), password)
      navigate('/teacher/dashboard', { replace: true })
    } catch (err) {
      setError(toFriendlyErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      // the blue-white palette of the student sign-in page, so the two match
      className={STUDENT_THEME_CLASS}
      cardTop={<LoginRoleSwitch current="teacher" />}
      title="เข้าสู่ระบบคุณครู"
      background={<LoginBackground />}
      footer={
        <div className="space-y-1">
          {ENABLE_TEACHER_REGISTRATION ? (
            <p>
              ยังไม่มีบัญชี?{' '}
              <Link to="/signup" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
                สมัครใช้งาน
              </Link>
            </p>
          ) : (
            <p className="text-balance">{TEACHER_REGISTRATION_DISABLED_MESSAGE}</p>
          )}
          <LoginCredit />
        </div>
      }
    >
      <form className="space-y-3" onSubmit={handleSubmit}>
        {error && <LoginError>{error}</LoginError>}

        <LoginField
          id="login-email"
          label="อีเมล"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <div>
          <LoginPasswordField
            id="login-password"
            label="รหัสผ่าน"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="flex justify-end">
            <Link to="/forgot-password" className="inline-flex min-h-11 items-center text-base font-medium text-primary hover:underline">
              ลืมรหัสผ่าน?
            </Link>
          </div>
        </div>

        <LoginSubmit submitting={submitting} />
      </form>

      <div className="mt-4 border-t border-border pt-4">
        <ClassPlayButton className="h-12 text-base" />
      </div>
    </AuthShell>
  )
}
