import { useStudentTheme } from '@/features/student-portal-v2/use-student-theme'
import { RequestRecoveryPage } from '@/features/password-recovery/request-recovery-page'

/** /student/forgot-password — see RequestRecoveryPage. */
export function StudentForgotPasswordPage() {
  useStudentTheme()
  return <RequestRecoveryPage audience="student" />
}
