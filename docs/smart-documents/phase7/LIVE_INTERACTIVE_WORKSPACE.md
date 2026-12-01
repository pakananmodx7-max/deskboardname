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

## Stage 1 — Auto Navigation + Persistent Chat (built, not deployed)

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

## Stage 2 — Live Progress + Field Highlight (designed)

Only real events, no percentages.

- **Source of events that exists today:** every tool call of the runtime is recorded by `hermes-agent`
  (`agent_log`) with the tool's name and time, and a job has its own states (queued, running, finished).
  The chat can show, while a job runs, the latest recorded tool call of the teacher's own connection,
  mapped by code to plain words: `search_staff` → "กำลังค้นทะเบียนบุคลากร", `search_templates` /
  `get_document_outline` → "กำลังอ่านแม่แบบ", `web_search` (once reported) → "กำลังค้นคว้าข้อมูล",
  `propose_document_changes` → "พร้อมให้ตรวจสอบและอนุมัติ". To verify first: that the teacher can read
  their own log rows under RLS (if not: a small read function — a migration, to be approved).
- "กำลังร่างเนื้อหา" has no event of its own (it is the model thinking between tool calls); it is shown
  only as "กำลังทำงาน" unless the runtime can stream — to be checked against the API server.
- **Highlight:** the Studio already receives the pending proposals of the open document; the fields a
  proposal changes (its diff paths) are marked in the form and on the page. Front-end code only.

## Stage 3 — Live Draft Preview + Interactive Collaboration (designed)

- **Temporary preview = the proposal applied to a copy.** The Studio already computes "the document
  after this proposal" for the review. Stage 3 shows that copy on the page, labelled clearly as
  "ตัวอย่างข้อเสนอ — ยังไม่บันทึก", with the changed fields highlighted and scroll-to-change (which
  the teacher can switch off). The stored document is untouched until the teacher accepts — the same
  proposal, revision and approval as today. The content shown has passed the server's schema check
  (hermes-agent 1.3.2), because only stored proposals are previewed.
- **Changing course mid-work:** a new instruction produces a new proposal; the earlier pending
  proposal of the same document is marked superseded (the status exists) so an older result can never
  be applied over the latest instruction; "ยกเลิกข้อเสนอ" = reject; "หยุดก่อน" = the existing job
  cancel; "ทำต่อ" = a new message in the same conversation. "เลื่อนไปดูผู้ลงนาม" = a UI Action
  `{type:"focus", section}` added to the same schema (front end scrolls; no model).
- Gradual, field-by-field appearance would need the runtime to stream partial tool arguments; it is
  not promised here. What is promised is proposal-by-proposal: each step the assistant finishes is
  visible on the page at once.

## Security and tokens

- Hermes gets no terminal, code execution or browser tool. The interface is moved only by validated
  UI Actions; rights are checked by the database when the page reads its data.
- Owner-only, RLS, approval, revision and audit are unchanged; nothing is saved by navigation,
  highlight or preview.
- Opening, scrolling, highlighting and progress are front-end code: no extra model call. Navigation
  by name costs no tokens. No tool or schema was added to what the model receives.
