import { toFriendlyErrorMessage } from '@/lib/errors'

/**
 * Like toFriendlyErrorMessage, but keeps the Thai message of an Error this feature threw itself
 * (e.g. "ไฟล์ใหญ่เกิน 25 MB") instead of replacing it with the generic fallback. Database and
 * network errors (they carry a `code`, or are not Thai) still go through the shared mapping.
 */
export function learningErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && !('code' in err) && /[฀-๿]/.test(err.message)) return err.message
  return toFriendlyErrorMessage(err, fallback)
}
