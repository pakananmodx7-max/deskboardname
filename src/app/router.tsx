import { Plus } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'

import { ProtectedRoute } from '@/components/auth/protected-route'
import { StudentProtectedRoute } from '@/components/auth/student-protected-route'
import { StudentLayout } from '@/layouts/student-layout'
import { PENDING_KEYS } from '@/features/exam-studio/studio-nav'
import { TeacherLayout } from '@/layouts/teacher-layout'
import { SemesterProvider } from '@/features/semester/semester-context'
import { StartupGate } from '@/features/startup/startup-gate'
import { AuthProvider } from '@/lib/auth-context'
import { SmartDocumentsGate } from '@/features/smart-documents/access'
import { ENABLE_SMART_DOCUMENTS, ENABLE_TEACHER_REGISTRATION } from '@/lib/feature-flags'
import { ForgotPasswordPage } from '@/pages/auth/forgot-password-page'
import { LoginPage } from '@/pages/auth/login-page'
import { ResetPasswordPage } from '@/pages/auth/reset-password-page'
import { SignupPage } from '@/pages/auth/signup-page'
import { GuestMediaPage } from '@/pages/guest/guest-media-page'
import { NotFoundPage } from '@/pages/not-found/not-found-page'
import { RootPage } from '@/pages/root/root-page'
import { StudentAttendancePage } from '@/pages/student/attendance/student-attendance-page'
import { StudentDashboardPage } from '@/pages/student/dashboard/student-dashboard-page'
import { StudentForgotPasswordPage } from '@/pages/student/forgot-password-page'
import { StudentGradesPage } from '@/pages/student/grades/student-grades-page'
import { StudentWorkPage } from '@/pages/student/assignments/student-work-page'
import { StudentLibraryPage } from '@/pages/student/library/student-library-page'
import { StudentMediaDetailPage } from '@/pages/student/media/student-media-detail-page'
import { StudentMediaPage } from '@/pages/student/media/student-media-page'
import { StudentNotificationsPage } from '@/pages/student/notifications/student-notifications-page'
import { StudentProfilePage } from '@/pages/student/profile/student-profile-page'
import { StudentLinkAccountPage } from '@/pages/student/link-account-page'
import { StudentLoginPage } from '@/pages/student/login-page'
import { StudentPendingPage } from '@/pages/student/pending-page'
import { StudentResetPasswordPage } from '@/pages/student/reset-password-page'
import { StudentSignupPage } from '@/pages/student/signup-page'
import { StudentAssignmentDetailPage } from '@/pages/student/subjects/student-assignment-detail-page'
import { StudentLessonPage } from '@/pages/student/subjects/student-lesson-page'
import { StudentLearningHistoryPage } from '@/pages/student/learning/student-learning-history-page'
import { StudentSubjectDetailPage } from '@/pages/student/subjects/student-subject-detail-page'
import { StudentSubjectsPage } from '@/pages/student/subjects/student-subjects-page'
import { AssignmentsRedirectPage } from '@/pages/teacher/assignments/assignments-redirect-page'
import { AttendanceRedirectPage } from '@/pages/teacher/attendance/attendance-redirect-page'
import { ClassroomDetailPage } from '@/pages/teacher/classrooms/classroom-detail-page'
import { ComingSoonModulePage } from '@/pages/teacher/coming-soon/coming-soon-module-page'
import { DocumentCenterPage } from '@/pages/teacher/documents/document-center-page'
import { DashboardPage } from '@/pages/teacher/dashboard/dashboard-page'
import { AgentToolsDevPage } from '@/pages/teacher/dev/agent-tools-dev-page'
import { GradesRedirectPage } from '@/pages/teacher/grades/grades-redirect-page'
import { HermesAgentPage } from '@/pages/teacher/hermes/hermes-agent-page'
import { IntegrationsPage } from '@/pages/teacher/integrations/integrations-page'
import { AttendanceReportPrintPage } from '@/pages/teacher/reports/attendance-report-print-page'
import { MissingReportPrintPage } from '@/pages/teacher/reports/missing-report-print-page'
import { ReportsPage } from '@/pages/teacher/reports/reports-page'
import { SettingsPage } from '@/pages/teacher/settings/settings-page'
import { ExamEditorPage } from '@/pages/teacher/exams/exam-editor-page'
import { ExamHistoryPage } from '@/pages/teacher/exams/exam-history-page'
import { ExamKeyPage } from '@/pages/teacher/exams/exam-key-page'
import { ExamListPage } from '@/pages/teacher/exams/exam-list-page'
import { ExamOverviewPage } from '@/pages/teacher/exams/exam-overview-page'
import { ExamReviewPage } from '@/pages/teacher/exams/exam-review-page'
import { ExamScoreCenterPage, ExamScorePickerPage } from '@/pages/teacher/exams/exam-score-center-page'
import { ExamGradebookPage } from '@/pages/teacher/exams/exam-gradebook-page'
import { ExamPublicationPage } from '@/pages/teacher/exams/exam-publication-page'
import { ExamPublicationListPage } from '@/pages/teacher/exams/exam-publication-list-page'
import { ExamPublicationHistoryPage } from '@/pages/teacher/exams/exam-publication-history-page'
import { StudentExamResultsPage } from '@/pages/student/grades/student-exam-results-page'
import { ExamAnalyticsPage, ExamAnalyticsPickerPage } from '@/pages/teacher/exams/exam-analytics-page'
import { ExamPendingPage } from '@/pages/teacher/exams/exam-pending-page'
import { ExamScanPage } from '@/pages/teacher/exams/exam-scan-page'
import { ExamScanReviewPage } from '@/pages/teacher/exams/exam-scan-review-page'
import { ExamSheetsPage } from '@/pages/teacher/exams/exam-sheets-page'
import { ExamTemplatesPage } from '@/pages/teacher/exams/exam-templates-page'
import { ExamWrittenPage } from '@/pages/teacher/exams/exam-written-page'
import { ExamWrittenScoresPage } from '@/pages/teacher/exams/exam-written-scores-page'
import { ExamStudioLayout } from '@/pages/teacher/exams/exam-studio-layout'
import { TeacherMediaEditorPage } from '@/pages/teacher/media/teacher-media-editor-page'
import { TeacherMediaPage } from '@/pages/teacher/media/teacher-media-page'
import { TeacherMediaPreviewPage } from '@/pages/teacher/media/teacher-media-preview-page'
import { StudentLinkRequestsPage } from '@/pages/teacher/student-link-requests/student-link-requests-page'
import { StudentsSectionLayout } from '@/pages/teacher/students/students-section-layout'
import { StudentsPage } from '@/pages/teacher/students/students-page'
import { WorkspacePage } from '@/pages/teacher/workspace/workspace-page'
import { LearningStudioPage } from '@/pages/teacher/subjects/learning-studio-page'
import { StudentAnalyticsPage } from '@/pages/teacher/subjects/student-analytics-page'
import { SubjectClassroomAssignmentDetailPage } from '@/pages/teacher/subjects/subject-classroom-assignment-detail-page'
import { SubjectClassroomWorkspacePage } from '@/pages/teacher/subjects/subject-classroom-workspace-page'
import { SubjectDetailPage } from '@/pages/teacher/subjects/subject-detail-page'
import { SubjectsPage } from '@/pages/teacher/subjects/subjects-page'

// Universal Smart Document Studio: a separate, lazily loaded chunk that is
// only routed when VITE_ENABLE_SMART_DOCUMENTS is on (off by default).
const DocumentStudioPage = lazy(() => import('@/pages/teacher/documents/document-studio-page'))
const DocumentDirectoryPage = lazy(() => import('@/pages/teacher/documents/document-directory-page'))
const DocumentImportPage = lazy(() => import('@/pages/teacher/documents/document-import-page'))
const smartDocumentRoutes = ENABLE_SMART_DOCUMENTS
  ? [
      {
        path: 'documents/studio',
        element: (
          <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">กำลังโหลด Document Studio…</p>}>
            <SmartDocumentsGate>
              <DocumentStudioPage />
            </SmartDocumentsGate>
          </Suspense>
        ),
      },
      {
        path: 'documents/import',
        element: (
          <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">กำลังโหลดหน้านำเข้าแบบฟอร์ม…</p>}>
            <SmartDocumentsGate>
              <DocumentImportPage />
            </SmartDocumentsGate>
          </Suspense>
        ),
      },
      {
        path: 'documents/directory',
        element: (
          <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">กำลังโหลดทะเบียนบุคลากร…</p>}>
            <SmartDocumentsGate>
              <DocumentDirectoryPage />
            </SmartDocumentsGate>
          </Suspense>
        ),
      },
    ]
  : []

const router = createBrowserRouter([
  {
    path: '/',
    element: <RootPage />,
  },
  { path: 'login', element: <LoginPage /> },
  // Teacher self-registration is behind ENABLE_TEACHER_REGISTRATION
  // (off for now): a direct visit goes to the teacher login page. The
  // database refuses new teacher accounts on its own as well (0028).
  { path: 'signup', element: ENABLE_TEACHER_REGISTRATION ? <SignupPage /> : <Navigate to="/login" replace /> },
  { path: 'forgot-password', element: <ForgotPasswordPage /> },
  { path: 'reset-password', element: <ResetPasswordPage /> },
  { path: 'student/login', element: <StudentLoginPage /> },
  // คลังสื่อแบบเยี่ยมชม (0060) — public on purpose: pick a subject, type a student number; the
  // database returns only that subject's published media (see guest-media-service.ts).
  { path: 'visit', element: <GuestMediaPage /> },
  { path: 'student/signup', element: <StudentSignupPage /> },
  // Student password recovery — public (no guard), so a recovery link is
  // never redirected away before the new password is saved.
  { path: 'student/forgot-password', element: <StudentForgotPasswordPage /> },
  { path: 'student/reset-password', element: <StudentResetPasswordPage /> },
  {
    path: 'student/link-account',
    element: (
      <StudentProtectedRoute>
        <StudentLinkAccountPage />
      </StudentProtectedRoute>
    ),
  },
  {
    path: 'student/pending',
    element: (
      <StudentProtectedRoute>
        <StudentPendingPage />
      </StudentProtectedRoute>
    ),
  },
  {
    path: '/student',
    element: (
      <StudentProtectedRoute>
        <StudentLayout />
      </StudentProtectedRoute>
    ),
    children: [
      { index: true, element: <Navigate to="/student/dashboard" replace /> },
      { path: 'dashboard', element: <StudentDashboardPage /> },
      { path: 'subjects', element: <StudentSubjectsPage /> },
      { path: 'subjects/:subjectId', element: <StudentSubjectDetailPage /> },
      { path: 'subjects/:subjectId/assignments/:assignmentId', element: <StudentAssignmentDetailPage /> },
      { path: 'subjects/:subjectId/lessons/:lessonId', element: <StudentLessonPage /> },
      // Student Portal V2: งานของฉัน is a destination again — every assignment of every subject,
      // each opening the same assignment page (and submission flow) as from its subject.
      { path: 'assignments', element: <StudentWorkPage /> },
      { path: 'library', element: <StudentLibraryPage /> },
      { path: 'media', element: <StudentMediaPage /> },
      { path: 'media/:mediaId', element: <StudentMediaDetailPage /> },
      { path: 'learning-history', element: <StudentLearningHistoryPage /> },
      { path: 'notifications', element: <StudentNotificationsPage /> },
      { path: 'profile', element: <StudentProfilePage /> },
      { path: 'attendance', element: <StudentAttendancePage /> },
      { path: 'grades', element: <StudentGradesPage /> },
      { path: 'grades/exams', element: <StudentExamResultsPage /> },
    ],
  },
  // A4 print preview of Reports → งานค้างส่ง — outside the teacher layout
  // so no sidebar/top bar reaches the paper; same auth guard and shared
  // semester selection as the teacher area.
  {
    path: '/teacher/reports/attendance/print',
    element: (
      <ProtectedRoute>
        <SemesterProvider>
          <AttendanceReportPrintPage />
        </SemesterProvider>
      </ProtectedRoute>
    ),
  },
  {
    path: '/teacher/reports/missing/print',
    element: (
      <ProtectedRoute>
        <SemesterProvider>
          <MissingReportPrintPage />
        </SemesterProvider>
      </ProtectedRoute>
    ),
  },
  {
    path: '/teacher',
    element: (
      <ProtectedRoute>
        <TeacherLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <Navigate to="/teacher/dashboard" replace /> },
      // The unified dashboard — former home, classroom overview and
      // classroom list in one page. The two retired URLs redirect here
      // (one hop, to a route that never redirects back — no loop).
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'classroom-management', element: <Navigate to="/teacher/dashboard" replace /> },
      { path: 'classrooms', element: <Navigate to="/teacher/dashboard#classrooms" replace /> },
      { path: 'classrooms/:classroomId', element: <ClassroomDetailPage /> },
      {
        path: 'students',
        element: <StudentsSectionLayout />,
        children: [
          { index: true, element: <StudentsPage /> },
          { path: 'requests', element: <StudentLinkRequestsPage /> },
        ],
      },
      { path: 'subjects', element: <SubjectsPage /> },
      { path: 'subjects/:subjectId', element: <SubjectDetailPage /> },
      { path: 'subjects/:subjectId/content', element: <LearningStudioPage /> },
      {
        path: 'subjects/:subjectId/classrooms/:classroomId',
        element: <SubjectClassroomWorkspacePage />,
      },
      {
        path: 'subjects/:subjectId/classrooms/:classroomId/assignments/:assignmentId',
        element: <SubjectClassroomAssignmentDetailPage />,
      },
      {
        path: 'subjects/:subjectId/classrooms/:classroomId/students/:studentId/analytics',
        element: <StudentAnalyticsPage />,
      },
      // The standalone attendance page was removed (attendance lives in each
      // subject's เช็คชื่อ tab); old URLs only redirect — see the page.
      { path: 'attendance', element: <AttendanceRedirectPage /> },
      { path: 'attendance/*', element: <AttendanceRedirectPage /> },
      { path: 'assignments', element: <AssignmentsRedirectPage /> },
      { path: 'grades', element: <GradesRedirectPage /> },
      // คำขอเชื่อมบัญชีนักเรียน moved under Students as an in-page tab
      // (Requirement 3) — this old URL/bookmark still goes somewhere real.
      { path: 'student-link-requests', element: <Navigate to="/teacher/students/requests" replace /> },
      { path: 'media', element: <TeacherMediaPage /> },
      { path: 'media/new', element: <TeacherMediaEditorPage /> },
      { path: 'media/:mediaId', element: <TeacherMediaEditorPage /> },
      { path: 'media/:mediaId/preview', element: <TeacherMediaPreviewPage /> },
      // Smart Exam Studio (Phase 11, migration 0047). Tools of later phases share one honest
      // "not available yet" page; unknown paths fall back to the list.
      {
        path: 'exams',
        element: <ExamStudioLayout />,
        children: [
          { index: true, element: <ExamOverviewPage /> },
          { path: 'list', element: <ExamListPage /> },
          { path: 'new', element: <ExamEditorPage /> },
          { path: ':examId/edit', element: <ExamEditorPage /> },
          { path: 'sheets', element: <ExamSheetsPage /> },
          { path: 'paper', element: <ExamWrittenPage /> },
          { path: 'key', element: <ExamKeyPage /> },
          { path: 'scan', element: <ExamScanPage /> },
          { path: 'scan/:batchId/review', element: <ExamScanReviewPage /> },
          { path: 'review', element: <ExamReviewPage /> },
          { path: 'history', element: <ExamHistoryPage /> },
          { path: 'written', element: <ExamWrittenScoresPage /> },
          { path: 'scores', element: <ExamScorePickerPage /> },
          { path: ':examId/scores', element: <ExamScoreCenterPage /> },
          { path: ':examId/gradebook', element: <ExamGradebookPage /> },
          { path: 'publication', element: <ExamPublicationListPage /> },
          { path: ':examId/publication', element: <ExamPublicationPage /> },
          { path: ':examId/publication/history', element: <ExamPublicationHistoryPage /> },
          { path: 'analytics', element: <ExamAnalyticsPickerPage /> },
          { path: ':examId/analytics', element: <ExamAnalyticsPage /> },
          { path: 'templates', element: <ExamTemplatesPage /> },
          ...PENDING_KEYS.map((key) => ({ path: key, element: <ExamPendingPage /> })),
          { path: ':other', element: <Navigate to="/teacher/exams/list" replace /> },
        ],
      },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'hermes', element: <HermesAgentPage /> },
      // The old AI Assistant demo chat is no longer this app's "AI" story
      // (Requirement 5) — superseded by the Hermes Agent Control Center.
      // ai-page.tsx itself is left in place, untouched, simply unrouted.
      { path: 'ai', element: <Navigate to="/teacher/hermes" replace /> },
      { path: 'integrations', element: <IntegrationsPage /> },
      { path: 'documents', element: <DocumentCenterPage /> },
      ...smartDocumentRoutes,
      // พื้นที่ทำงานของฉัน — the teacher's private notes, links and tasks
      // (0033_teacher_workspace.sql). Teacher-only: <ProtectedRoute> above
      // keeps students out and RLS limits every row to its owner.
      { path: 'workspace', element: <WorkspacePage /> },
      // The old "งานและเตือนความจำ" placeholder is now the workspace's tasks.
      { path: 'tasks', element: <Navigate to="/teacher/workspace?tab=tasks" replace /> },
      { path: 'add-module', element: <ComingSoonModulePage icon={Plus} title="เพิ่มระบบใหม่" description="บอกเราว่าคุณอยากให้เพิ่มระบบอะไรเข้ามาในแพลตฟอร์มนี้ต่อไป" /> },
      { path: 'settings', element: <SettingsPage /> },
      // TEMPORARY developer-only diagnostic panel for the Teacher Agent
      // Tool Layer (supabase/functions/teacher-agent-tools) — reachable
      // only by URL, deliberately NOT added to nav-items.ts. Still fully
      // gated by the surrounding <ProtectedRoute>/<TeacherLayout>
      // above: an unauthenticated or student-role session never reaches
      // it, same as every real teacher page. Remove this route once the
      // Teacher Agent Tool Layer has a real (non-diagnostic) UI.
      { path: 'dev/agent-tools', element: <AgentToolsDevPage /> },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
])

export function AppRouter() {
  return (
    <AuthProvider>
      <StartupGate>
        <RouterProvider router={router} />
      </StartupGate>
    </AuthProvider>
  )
}
