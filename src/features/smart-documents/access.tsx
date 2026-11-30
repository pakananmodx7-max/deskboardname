import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { dataMode } from '@/lib/data-mode'
import { supabase } from '@/lib/supabase'

/**
 * Who may open Smart Documents — asked from the DATABASE, not decided here.
 *
 * The build flag (VITE_ENABLE_SMART_DOCUMENTS) only says whether the pages
 * exist in this build. Whether THIS account may use them is the database's
 * answer (smart_doc_is_staff(): the feature switch, the teacher role and,
 * since migration 0041, the access list). Every table and function of Smart
 * Documents asks the same question, so an account that is refused here
 * could read or write nothing even if it reached the pages another way.
 *
 * Demo mode has no database: the pages run on canned data, as before.
 */
export type SmartDocumentsAccess = 'checking' | 'allowed' | 'denied'

export async function fetchSmartDocumentsAccess(): Promise<SmartDocumentsAccess> {
  if (dataMode === 'demo' || !supabase) return 'allowed'
  try {
    const { data, error } = await supabase.rpc('smart_doc_is_staff')
    // an error (the function is missing, the network failed) is never read as permission
    return !error && data === true ? 'allowed' : 'denied'
  } catch {
    return 'denied'
  }
}

export function useSmartDocumentsAccess(): SmartDocumentsAccess {
  const [access, setAccess] = useState<SmartDocumentsAccess>(dataMode === 'demo' || !supabase ? 'allowed' : 'checking')
  useEffect(() => {
    let alive = true
    void fetchSmartDocumentsAccess().then((next) => alive && setAccess(next))
    return () => {
      alive = false
    }
  }, [])
  return access
}

/** Renders its children only for an account the database lets in; nothing while it is still asking. */
export function SmartDocumentsOnly({ children }: { children: ReactNode }) {
  return useSmartDocumentsAccess() === 'allowed' ? <>{children}</> : null
}

/** A whole page of Smart Documents: the page for an allowed account, a plain notice otherwise. */
export function SmartDocumentsGate({ children }: { children: ReactNode }) {
  const access = useSmartDocumentsAccess()
  if (access === 'allowed') return <>{children}</>
  if (access === 'checking') return <p className="p-6 text-sm text-muted-foreground">กำลังตรวจสอบสิทธิ์…</p>
  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center" data-testid="smart-documents-denied">
      <h1 className="text-base font-semibold">ยังไม่เปิดให้บัญชีนี้ใช้งาน</h1>
      <p className="text-sm text-muted-foreground">Document Studio อยู่ระหว่างทดลองใช้เฉพาะผู้ดูแลระบบ ระบบเอกสารเดิมยังใช้งานได้ตามปกติ</p>
      <Link to="/teacher/documents" className="text-sm font-medium text-primary underline underline-offset-2">
        กลับไปที่ระบบเอกสาร
      </Link>
    </div>
  )
}
