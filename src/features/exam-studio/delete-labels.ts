import type { DeletionCountKey } from '@/services/exam-delete-service'

/** what each count means to a teacher, in the order they are shown */
export const DELETION_LABEL: [DeletionCountKey, string][] = [
  ['classrooms', 'ห้องเรียนที่ผูกกับการสอบ (เฉพาะการผูก ห้องเรียนไม่ถูกลบ)'],
  ['sections', 'ส่วนของข้อสอบ'],
  ['answer_sheets', 'กระดาษคำตอบปรนัยที่ออกแล้ว'],
  ['answer_keys', 'เฉลย'],
  ['answer_key_versions', 'เวอร์ชันของเฉลย'],
  ['written_docs', 'เอกสารข้อเขียน'],
  ['written_doc_versions', 'เวอร์ชันของเอกสารข้อเขียน'],
  ['written_sheets', 'กระดาษคำตอบข้อเขียนที่ออกแล้ว'],
  ['scan_batches', 'รอบการสแกน'],
  ['scan_results', 'ผลการสแกน'],
  ['scan_review_log', 'ประวัติการตรวจทานผลสแกน'],
  ['written_scores', 'คะแนนข้อเขียนฉบับร่าง'],
  ['written_score_log', 'ประวัติการแก้คะแนนข้อเขียน'],
  ['score_reviews', 'คะแนนที่ยืนยันในศูนย์รวมคะแนน (ยังไม่เผยแพร่)'],
  ['score_review_log', 'ประวัติการยืนยันคะแนน'],
  ['gradebook_attempts', 'ครั้งที่ลองบันทึกลงสมุดคะแนนแต่ไม่ได้เขียนคะแนน'],
  ['audit_log', 'ประวัติการแก้ไขรายการสอบ'],
]
