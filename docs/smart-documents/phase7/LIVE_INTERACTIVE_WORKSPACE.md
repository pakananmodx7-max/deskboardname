# MainName — Live Interactive Workspace

เมนเนม takes the teacher to the place of work and works there with them, visibly, under the same
approvals. Built on what exists: Hermes + the Class N MCP tools + the Document Studio + the one chat
panel. No new assistant panel, no new framework, nothing executed in the browser that the assistant wrote.

## Effect on Phase 6

None while it is not deployed. Stage 1 is **web only**: no migration, no Edge Function change, no new
tool or schema sent to the model, no change to the chat app. The acceptance run of Phase 6 is done on
the deployed release (`264c9f0`) and is not affected. One sentence was added to the worker rules
(how the model asks for a page); it only takes effect with a later worker image and is not needed for
Stage 1, whose "open …" requests are handled without a model.

## Stage 1 — Auto Navigation + Persistent Chat (deployed, `ea5180d`)

**UI Action** (`src/features/hermes-assistant/ui-actions.ts`): data, never code.

```
{ "type": "open", "target": <one of a fixed list>, "documentId"?: uuid, "label"?: text }
```

- Targets are a fixed list mapped to routes of this app (the route allowlist): `document`,
  `documents`, `staff_directory`, `dashboard`, `subjects`, `students`, `reports`, `calendar`, `tasks`,
  `workspace`, `settings`, `assistant_settings`. A new page = one line. Anything else — another type,
  an unknown target, a bad id, an address — is dropped.
- Opening: the shell reads the document with the teacher's own session first (Row Level Security
  decides; a document that is not theirs is "not found"), then moves with the app's router.
- Two sources, one path:
  1. **No model at all** (`navigation.ts`): "เปิดคำสั่งวันพ่อ", "เปิดแผนการสอนล่าสุด", "เปิดเอกสารล่าสุด",
     "พาไปหน้าทะเบียนบุคลากร". The teacher's own documents are looked up by type and words of the title.
     One match opens at once; several are offered as buttons; none is said plainly. 0 tokens.
     An address ("เปิดหน้า http://…") is never navigation and goes to the assistant and its guard.
  2. **The assistant's reply** may end with `<<CLASSN_ACTION {…}>>` lines (ids from `search_documents`
     only). The line is removed from the text shown and validated like any input; one action opens,
     several are a choice.
- After the teacher approves a new draft, the Studio opens on it by itself while the assistant goes on
  to write the content.

**Persistent chat** (already how the panel is built, now covered by a test): the panel lives above the
pages, so moving does not close it, lose the conversation, or stop a running job; the page context
becomes the document just opened, so nothing is chosen or explained twice.

Tests: unit (schema, refusals, parser, navigation intents and answers) and in the browser against the
real stack (`documents-ui-it.mjs`): open a document by what it is, the chat still open with its
conversation and the new context, a page by name, a document that does not exist, and no job or
runtime call for any of it. The other browser suites pass unchanged (41, 28, 83).

## Stages 2 and 3 — Live Progress, Highlight, Proposal Preview (built together, web only)

No migration, no Edge Function change, no new tool, no model call for any of it.

**Live progress from real events.** Every Class N tool call of the runtime is already recorded by
`hermes-agent` in `agent_activity_log` (tool name, time), and the teacher may read their own rows
(existing policy). While a job runs, the chat asks for the latest row since the job began and says it
in plain words from a fixed table (`progress.ts`): "กำลังค้นทะเบียนบุคลากร", "กำลังอ่านแม่แบบและโครงเอกสาร",
"ใส่เนื้อหาเป็นข้อเสนอแล้ว — พร้อมให้ตรวจสอบและอนุมัติ" … No percentage, nothing invented.
Limits, stated plainly: the time the model spends thinking and writing has no event, so the line keeps
the last real step; Hermes's own web search is not recorded in Class N, so "กำลังค้นคว้า" is not shown.

**Proposal preview on the page, automatically.** While proposals wait on the open draft, the page and
the form show the document *as it would be* — a computation on a copy (`combineProposals`), never
saved. A bar says "ตัวอย่างข้อเสนอของเมนเนม — ยังไม่บันทึก"; "ดูเอกสารเดิม" switches to the stored
document and back (the same button is on the chat card). The form is read-only while it shows the
preview; every command, check and export keeps working on the stored document.

**Highlight.** On the page, every text that is not on the stored document's page is marked (new
subject, rationale, departments, names, duties). In the form, the changed fields are marked. The
first change is brought into view; the teacher can switch that off.

**Several proposals, one preview — and one decision.**
- Applied oldest first, each to the result of the ones before: proposals on different fields add up;
  where two write the same place, the later one wins. This is exactly what accepting them in that
  order does, so what is previewed is what is saved.
- "Replaced" is narrow on purpose: a proposal is marked "ถูกแทนที่" only when later proposals write
  every place it writes (the same field, or a field containing it). A proposal on another field, or
  only partly covered, stays. A change inside a list (add, edit, remove an item) never replaces
  anything; it builds on what is there.
- The chat shows ONE card: each proposal with its state, what changes in total, details before/after,
  and **ยอมรับทั้งหมด · ปฏิเสธ (all or one) · ดูเอกสารเดิม**. Accepting re-reads the document, applies
  the applicable proposals in order through the same API as always (each a revision of the teacher
  linked to its proposal), and closes the replaced ones as rejected — so an older result can never be
  applied over a newer one later.
- Known limit: when two proposals each replace a whole list (the committees), the later list is what
  is kept, as shown in the preview. The teacher sees that result before accepting.

**Conversation.** Add, remove, move people, change duties, "ยกเลิกข้อเสนอ" (reject), "หยุดก่อน" (the
existing cancel) are ordinary messages in the same chat; each finished step appears on the page as a
new preview. Word-by-word streaming is not part of this.

Tests: `combined-proposals.test.ts` (adds up; same field; partial overlap; whole list; a proposal that
no longer applies; accept order and closing), and in the browser `secretary-ui-it.mjs` 52 of 52 —
preview shown without pressing anything, marks on page and form, stored document unchanged, view
original and back, tool calls recorded and readable by the teacher, two instructions before accepting
→ one card, one preview, accepted as previewed. The other suites pass (26, 28, 83).

## Security and tokens

- Hermes gets no terminal, code execution or browser tool. The interface is moved only by validated
  UI Actions; rights are checked by the database when the page reads its data.
- Owner-only, RLS, approval, revision and audit are unchanged; nothing is saved by navigation,
  highlight or preview.
- Opening, scrolling, highlighting and progress are front-end code: no extra model call. Navigation
  by name costs no tokens. No tool or schema was added to what the model receives.
