# Thai paragraphs in OOXML — what the format offers, and what the layouts use

29 Nov 2569 · background for ADR-0021

## What was wrong (seen in Microsoft Word by the owner)

Some lines of the exported orders had their Thai letters spread far apart. The file explains it:

| In the file that was opened in Word | Effect in Word |
|---|---|
| Body style and 3 paragraphs used `w:jc="thaiDistribute"` | Thai Distributed spreads the slack of a line **between letters**. A line that ends early gets its letters pulled apart to reach the margin |
| 84 × U+200D + 84 × U+2060 + 2 × U+00A0 at paragraph ends (the "orphan control" of Phase 4.2) | They made the tail of a paragraph unbreakable, so the line before it ended early — exactly the short line Thai Distributed then stretched |

LibreOffice 24.2 ignores `thaiDistribute` (it renders it left-aligned), which is why the render lab did not show the problem. **A LibreOffice render is not evidence about Word.**

## What OOXML has for paragraph layout

| Mechanism | Element | Use for Thai official documents |
|---|---|---|
| Justify | `w:jc w:val="both"` | Stretches the spaces of a line; letters keep their normal spacing. **Default for body text now** |
| Thai Distributed | `w:jc w:val="thaiDistribute"` | Spreads between letters. Looks good only when every line is nearly full; kept as an opt-in (`"x-style": { "justify": "thai-distribute" }`) |
| Distribute | `w:jc w:val="distribute"` | Spreads every line including the last. Never used |
| Language of the text | `w:lang w:bidi="th-TH"` | Word breaks lines with its Thai dictionary and proofs as Thai. **Now written in the document defaults** |
| Line spacing | `w:spacing w:line="240" w:lineRule="auto"` | 1.0 = 240. In the document defaults and every paragraph style |
| Paragraph spacing | `w:spacing w:before / w:after` | 0 for ordinary paragraphs; a heading or the signature carries its own value |
| First-line / hanging indent | `w:ind w:firstLine / w:hanging / w:left` | 2.5 cm first line in the body style; hanging indents for numbered items |
| Tab stops | `w:tabs` + `<w:tab/>` | Label–value lines of the official letter |
| Keep with next / keep lines | `w:keepNext`, `w:keepLines` | Headings stay with their list; the closing paragraph and the date stay with the signature |
| Widow/orphan control | `w:widowControl` | **Lines**, not words: stops a single line of a paragraph being alone on a page. On by default in Word |
| Character spacing | `w:rPr/w:spacing` | Must be absent (= Normal). Tests fail if any run carries it |
| Character scale | `w:rPr/w:w` | 100 %, written in the document defaults |
| Fit text / kerning | `w:fitText`, `w:kern` | Not used |
| Manual line break | `w:br` | Not used |
| No-break space, word joiner | U+00A0, U+2060, U+200D | Characters in the text, not formatting — see below |

**There is no OOXML setting that keeps a short last WORD off a line of its own.** Widow/orphan control works on lines and pages. The only way to influence where a line breaks inside a paragraph is to change the text (a no-break character) or the geometry (indent, margins, font size) — and the font size must not be reduced.

## Decision

1. Body text is **Justify (`both`)**, character spacing Normal, scale 100 %, line spacing 1.0, 0 pt before/after.
2. **No invisible character is inserted by default.** The orphan-control pass stays in the code as a per-template option (`"x-style": { "orphanControl": true }`) for a school that prefers it and accepts that those characters live in the Word file (search, copy and editing see them).
3. A paragraph that still contains a dotted gap is left-aligned: a gap is one unbreakable chunk, and justifying around it would stretch the line.
4. A short last word on its own line is therefore **possible** again. The standards-based ways to avoid a particular one are the author's: reword the sentence, or adjust the template's margins or indent in `x-style`.

## Still to confirm in Microsoft Word

Word cannot be run in the development environment. The owner is asked to open the new files and check: letter spacing on every line, the right edge of justified paragraphs, the page breaks, and that Find works on text at the end of a paragraph.
