import { useEffect } from 'react'

/** the class that carries the portal palette (see index.css) */
export const STUDENT_THEME_CLASS = 'student-portal'

/**
 * Puts the portal palette on <body> while a student page is mounted, so everything rendered
 * outside the page root (toasts, dialogs) matches. Removed on unmount — teacher pages never get it.
 */
export function useStudentTheme(): void {
  useEffect(() => {
    document.body.classList.add(STUDENT_THEME_CLASS)
    return () => document.body.classList.remove(STUDENT_THEME_CLASS)
  }, [])
}
