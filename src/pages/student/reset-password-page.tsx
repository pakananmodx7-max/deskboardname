import { useStudentTheme } from '@/features/student-portal-v2/use-student-theme'
import { ResetPasswordView } from '@/features/password-recovery/reset-password-view'

/** /student/reset-password — the student recovery link's landing page. */
export function StudentResetPasswordPage() {
  useStudentTheme()
  return <ResetPasswordView audience="student" />
}
