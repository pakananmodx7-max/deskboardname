import { readFileSync } from 'node:fs'

import { beforeEach, describe, expect, it, vi } from 'vitest'

// ยกเลิกการเช็คชื่อ (0046): the client only ever calls the ownership-checked
// RPC — never a table delete — and explains a missing migration in Thai.

const calls: { fn: string; args: Record<string, unknown> }[] = []
let response: { data: unknown; error: unknown; status?: number } = { data: 1, error: null }
const client = {
  rpc: (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args })
    return Promise.resolve(response)
  },
}

vi.mock('@/lib/supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/supabase')>()),
  supabase: null,
  getSupabaseClient: () => client,
}))

const service = await import('./attendance-service')

beforeEach(() => {
  calls.length = 0
  response = { data: 1, error: null }
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('clearAttendanceRecords', () => {
  it('calls clear_attendance_records with the exact session keys and students', async () => {
    await expect(service.clearAttendanceRecords('room-1', '2026-12-10', ['s1'], 'subj-1', 2)).resolves.toBe(1)
    expect(calls).toEqual([
      {
        fn: 'clear_attendance_records',
        args: { p_classroom_id: 'room-1', p_attendance_date: '2026-12-10', p_student_ids: ['s1'], p_subject_id: 'subj-1', p_period_number: 2 },
      },
    ])
  })

  it('sends nothing for an empty list', async () => {
    await expect(service.clearAttendanceRecords('room-1', '2026-12-10', [])).resolves.toBe(0)
    expect(calls).toHaveLength(0)
  })

  it('a database without 0046 gives a clear Thai message, not a generic failure', async () => {
    response = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.clear_attendance_records' }, status: 404 }
    await expect(service.clearAttendanceRecords('room-1', '2026-12-10', ['s1'])).rejects.toBeInstanceOf(service.AttendanceClearUnavailableError)
  })

  it('a permission error is passed through unchanged (the server decides)', async () => {
    const error = { code: '42501', message: 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' }
    response = { data: null, error, status: 403 }
    await expect(service.clearAttendanceRecords('room-1', '2026-12-10', ['s1'])).rejects.toBe(error)
  })

  it('there is no table-level delete of attendance_records anywhere in the client', () => {
    const source = readFileSync(new URL('./attendance-service.ts', import.meta.url), 'utf-8')
    expect(source).not.toMatch(/from\('attendance_records'\)[\s\S]{0,80}\.delete\(/)
  })
})

describe('the board and the real tab', () => {
  const board = readFileSync(new URL('../features/attendance/attendance-board.tsx', import.meta.url), 'utf-8')
  const realTab = readFileSync(new URL('../features/subjects-real/tabs/attendance-tab.tsx', import.meta.url), 'utf-8')

  it('the ⋯ menu offers "ยกเลิกการเช็คชื่อ" only for a student who is checked', () => {
    expect(board).toContain("label: 'ยกเลิกการเช็คชื่อ'")
    expect(board).toMatch(/current === 'unchecked'\s*\?\s*\[\]/)
    expect(board).toContain('onChange(withCleared(entries, studentId), [studentId])')
  })

  it('the real tab clears through the RPC scoped to the same classroom, subject, date and คาบ as the save', () => {
    expect(realTab).toContain('clearAttendanceRecords(classroomId, date, clearIds, subject.id, periodNumber)')
    expect(realTab).toContain('for (const id of clearedIds) delete next[id]')
  })
})
