import { createMemoryStore } from '../api/memory-store.ts'
import type { SmartDocStore } from '../api/store.ts'
import { DEMO_CATEGORIES, DEMO_EXAM_DRAFT, DEMO_ORDER_2568, DEMO_TEMPLATES, DEMO_USER_ID } from './demo-templates.ts'

/** A fresh demo store per page visit: last year's order (final), an exam
 * draft, and one sample "Hermes" proposal so the review flow can be seen. */
export function createDemoStore(): SmartDocStore {
  return createMemoryStore({
    userId: DEMO_USER_ID,
    categories: DEMO_CATEGORIES,
    templates: DEMO_TEMPLATES,
    documents: [
      {
        document: {
          id: 'demo-doc-order-2568',
          ownerId: DEMO_USER_ID,
          templateVersionId: 'tpl-order-v1',
          categoryKey: 'official_order',
          title: 'คำสั่งแต่งตั้งคณะกรรมการ สัปดาห์วิทยาศาสตร์ 2568',
          status: 'final',
          data: DEMO_ORDER_2568,
          numeralStyle: 'thai',
          academicYear: '2568',
          semester: '1',
          sourceDocumentId: null,
          finalizedAt: '2025-08-01T09:00:00.000Z',
          cancelledAt: null,
          createdAt: '2025-07-28T09:00:00.000Z',
          updatedAt: '2025-08-01T09:00:00.000Z',
        },
      },
      {
        document: {
          id: 'demo-doc-exam',
          ownerId: DEMO_USER_ID,
          templateVersionId: 'tpl-exam-v1',
          categoryKey: 'exam',
          title: 'ข้อสอบกลางภาค วิทยาศาสตร์ 5',
          status: 'draft',
          data: DEMO_EXAM_DRAFT,
          numeralStyle: 'arabic',
          academicYear: '2569',
          semester: '2',
          sourceDocumentId: null,
          finalizedAt: null,
          cancelledAt: null,
          createdAt: '2026-11-20T09:00:00.000Z',
          updatedAt: '2026-11-25T09:00:00.000Z',
        },
      },
    ],
    changeSets: [
      {
        id: 'demo-cs-agent',
        documentId: 'demo-doc-exam',
        commands: [
          {
            type: 'add_block_item',
            path: ['parts', 0, 'items'],
            item: { kind: 'choice', text: 'ข้อใดเป็นสารประกอบ', choices: [{ text: 'ออกซิเจน' }, { text: 'น้ำ' }, { text: 'ทองคำ' }, { text: 'ไนโตรเจน' }], answer: 2, score: 1 },
          },
        ],
        summary: '(ตัวอย่าง) Hermes เสนอเพิ่มข้อสอบ 1 ข้อในตอนที่ 1',
        status: 'pending',
        actorType: 'agent',
        proposedBy: null,
        decidedAt: null,
        appliedSeq: null,
        createdAt: '2026-11-26T09:00:00.000Z',
      },
    ],
  })
}
