/**
 * What the assistant is CALLED in Class N. One place, so a rename never
 * leaves a stray name behind.
 *
 * This is a display name only. Everything technical — the Hermes runtime,
 * its container, the Edge Functions, the database tables, the MCP server,
 * the API endpoints and the Telegram bot — keeps its own name.
 */

export const ASSISTANT_NAME = 'เมนเนม'
export const ASSISTANT_NAME_EN = 'MainName'

/** the first thing a new conversation shows */
export const ASSISTANT_WELCOME = `สวัสดีครับ ผม${ASSISTANT_NAME} ผู้ช่วยส่วนตัวของคุณ พร้อมช่วยจัดการงานและข้อมูลใน Class N ครับ`

/** one line under it: what it may and may not do by itself */
export const ASSISTANT_WELCOME_HINT = 'ถามข้อมูล หรือสั่งงานได้เลย — ทุกการเปลี่ยนแปลงต้องให้คุณกดอนุมัติก่อนเสมอ'
