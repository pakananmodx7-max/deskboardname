# CSS Architecture และ Design Tokens — Class N

ปรับปรุงครั้งล่าสุด: 12 ธ.ค. 2569 (UI/UX Polish, branch `feature/smart-exam-studio`)
แนวทาง: **Modern RawBlock — Academic Edition** สำหรับ Smart Exam Studio โดย Student Portal ยังใช้ธีมสีฟ้าเดิม

## 1. โครงสร้างเดิมที่ใช้ต่อ (ไม่ได้สร้างระบบใหม่)

| ชั้น | ที่อยู่ | หน้าที่ |
|---|---|---|
| Tailwind v4 theme | `src/index.css` → `@theme inline` | แปลง CSS variables เป็น utility (`bg-primary`, `text-muted-foreground`, `rounded-lg` …) |
| Root tokens | `src/index.css` → `:root` และ `:root[data-theme='dark']` | ค่ากลางของทั้งแพลตฟอร์ม (ครู ผู้บริหาร) |
| Theme scopes | `.student-portal` (สีฟ้า, เดิม) และ `.theme-academic` (ใหม่) | เปลี่ยนค่า token เฉพาะ subtree ของตัวเอง ไม่แตะหน้าอื่น |
| Components | `src/components/ui/*` (cva) | ปุ่ม ช่องกรอก ป้าย กล่องโต้ตอบ — อ่าน token ไม่ใช้สีตายตัว |
| Shared layer | `@layer components` ใน `src/index.css` | คลาสเสริมที่ใช้ซ้ำ: `.kc-label`, `.kc-scroll-x` |

กฎ: **ไม่มี global override ใหม่** ทุกการเปลี่ยนรูปลักษณ์ของ Studio อยู่ใต้ `.theme-academic` เท่านั้น ค่า default ใน `:root`
ที่เพิ่มเข้าไปสร้างหน้าตาเดิมทุกพิกเซล (เช่น `--radius-control: 9999px` = ปุ่มมนเต็มแบบเดิม)

## 2. Design Tokens

### สี (Color tokens)

| Token | ค่าเริ่มต้น (`:root`) | `.theme-academic` | ใช้กับ |
|---|---|---|---|
| `--background` | เดิม | `#f4f5f7` (เทาอ่อน) | พื้นหน้า |
| `--foreground` | เดิม | `#1f2933` (charcoal) | ตัวอักษรหลัก |
| `--card` / `--popover` | เดิม | `#ffffff` | การ์ด กล่องโต้ตอบ |
| `--primary` | เดิม | `#1f5fa8` (น้ำเงิน) | ปุ่มหลัก ลิงก์ เมนูที่เลือก |
| `--primary-hover` | เดิม | `#194d89` | hover ของปุ่มหลัก |
| `--secondary` / `--secondary-foreground` | เดิม | `#edf1f6` / `#1b4f8c` | ปุ่มรอง |
| `--muted` / `--muted-foreground` | เดิม | `#f1f3f5` / `#555f6b` | ข้อความรอง พื้นรอง |
| `--border` / `--input` | เดิม | `#dde1e6` / `#c6cdd5` | เส้นขอบ ขอบช่องกรอก |
| `--ring` | เดิม | `#1f5fa8` | focus ring |
| `--info` / `--info-foreground` | `#2f6db0` / `#fff` (ใหม่) | `#1f5fa8` | ประกาศข้อมูลทั่วไป |
| `--success` `--warning` `--destructive` | เดิม | เดิม | สถานะ เขียว / ส้ม / แดง เท่านั้น |

ความต่างสี (WCAG, วัดแล้ว): charcoal บนขาว 14.8:1 · ข้อความรองบนพื้น 6.0:1 · ขาวบนน้ำเงินหลัก 6.4:1 · น้ำเงินบนพื้น 5.9:1
— ผ่าน AA ทุกคู่ มีค่าโหมดมืดของ `.theme-academic` แยกต่างหาก (`:root[data-theme='dark'] .theme-academic`)

### ตัวอักษร (Typography)

| รายการ | ค่า |
|---|---|
| Font family | `--font-sans: "Noto Sans Thai", "Inter", system-ui` (โหลดจาก Google Fonts ใน `index.html`, เดิม) |
| Line height ภาษาไทย | `--leading-thai: 1.6` (ใช้ใน `.theme-academic`) |
| ขนาด | ใช้สเกล Tailwind: `text-xs` 12 · `text-sm` 14 · `text-base` 16 · `text-lg` 18 · `text-2xl` 24 · `text-3xl/4xl` สำหรับตัวเลขคะแนน |
| ตัวเลข | `tabular-nums` ทุกคอลัมน์คะแนน |
| ป้ายภาษาไทย | `.kc-label` = `text-wrap: balance` — ไม่ให้ป้ายสั้นตัดกลางคำ (เช่น "ต้องตรวจ/ทาน") |

### ระยะ ขอบ มุม เงา

| Token | `:root` | `.theme-academic` |
|---|---|---|
| Spacing | สเกล Tailwind 4 px (`gap-2` 8, `gap-3` 12, `p-4` 16) | เดิม |
| `--border-width` / `--border-width-strong` | `1px` / `2px` | เดิม — เส้นซ้ายของกล่องประกาศใช้ strong |
| `--radius` (การ์ด `rounded-lg`) | `1rem` | `0.5rem` |
| `--radius-2xl` | เดิม | `0.625rem` |
| `--radius-control` (ปุ่ม) | `9999px` | `0.5rem` |
| `--radius-chip` (ป้าย ชิป) | `9999px` | `0.375rem` |
| `--shadow-card` (`.shadow-soft`) | ค่าเดิม | ไม่มีเงา — ใช้เส้นขอบแทน |
| `--shadow-overlay` (`.shadow-elevated`) | ค่าเดิม | เงาเบาลง (กล่องโต้ตอบ แถบล่าง) |

### Breakpoints

`sm` 640 · `md` 768 (แท็บเล็ต) · `lg` 1024 · `xl` 1280 · ทดสอบจริงที่ 390 / 768 / 1440 px

## 3. Shared Components (ใหม่ ใช้ซ้ำได้ทั้งแพลตฟอร์ม)

| Component | ไฟล์ | ใช้แทน |
|---|---|---|
| `ThemeScope` + `useThemeScope()` | `components/ui/theme-scope.tsx`, `theme-scope-context.ts` | ส่งคลาสธีมเข้า Dialog/Sheet ที่ render ใน portal |
| `Notice` (info / private / warning / danger / success, `compact`) | `components/ui/notice.tsx` | กล่องประกาศที่เคยเขียนซ้ำหลายหน้า; `compact` ย่อเหลือ 2 บรรทัดบนจอเล็กกว่า 1024 px พร้อมปุ่ม "อ่านเพิ่ม" (ข้อความครบอยู่ใน DOM) |
| `StatGrid` | `components/ui/stat-grid.tsx` | ตารางตัวเลขสรุป 2 คอลัมน์ / 4 คอลัมน์จาก 1024 px ความสูงเท่ากัน |
| `TableFrame` + `stickyCell` | `components/ui/table-frame.tsx` | กรอบตารางกว้าง: เลื่อนแนวนอนได้ด้วยคีย์บอร์ด (`role=region`, `tabIndex=0`) เงาขอบขวาบอกว่ามีคอลัมน์ต่อ คอลัมน์ชื่อตรึงซ้าย |
| `Stepper` | `components/ui/stepper.tsx` | ขั้นตอนที่มีลำดับจริง: เสร็จแล้ว / ปัจจุบัน (`aria-current="step"`) / ยังไม่ถึง |
| `FilterChip` | `components/ui/filter-chip.tsx` | ชิปตัวกรองที่มีจำนวน (`aria-pressed`) |
| `useScrollEdges` | `hooks/use-scroll-edges.ts` + `.kc-scroll-x` | เมนูเลื่อนแนวนอนที่จางขอบเมื่อมีรายการซ่อนอยู่ และเลื่อนเมนูที่เลือกมาไว้กลาง |
| `ErrorState` (`what`) | `features/student-portal-v2/ui.tsx` | บอกว่าโหลดอะไรไม่สำเร็จ ยืนยันว่ายังไม่มีอะไรเปลี่ยน มีปุ่มลองอีกครั้ง |

Variants ที่มีอยู่แล้วและใช้ต่อ: `Button` (default / secondary / outline / ghost / destructive; size sm / default / lg / icon),
`Input`, `NativeSelect`, `Badge`, `Dialog`, `Sheet` — เปลี่ยนเฉพาะมุมให้อ่าน `--radius-control` / `--radius-chip`

## 4. สถานะ Focus / Hover / Keyboard

- ทุกปุ่ม ลิงก์ และกรอบตารางที่เลื่อนได้ ใช้ `focus-visible:ring` จาก `--ring` (เดิม)
- เมนู Studio: ลิงก์ 13 รายการเป็น `<a>` ตามลำดับเดิมใน 4 กลุ่ม (`<ul aria-labelledby>`), เมนูปัจจุบันมี `aria-current="page"`
- ชิปตัวกรองใช้ `aria-pressed`; Stepper มีข้อความสถานะสำหรับโปรแกรมอ่านหน้าจอ
- ปุ่มบนมือถือสูงอย่างน้อย 40–48 px (กล้องสแกน: ปุ่มถ่าย 48 px)

## 5. กฎภาษาไทย

- ไม่ใช้ `word-break: break-all` — ใช้การตัดคำของเบราว์เซอร์ (ICU) + `.kc-label` สำหรับป้ายสั้น
- ชื่อยาวในตารางใช้ `truncate` พร้อม `title` แทนการตัดกลางคำ
- ข้อจำกัด: เบราว์เซอร์ยังอาจตัดคำประสม เช่น "เผย|แพร่" ที่ขอบบรรทัดในหัวเรื่องยาวบนมือถือ (ตัดระหว่างคำจริงสองคำ ไม่ใช่กลางคำ)

## 6. Student Portal

`.student-portal` ไม่ถูกแก้ไข ปุ่มในพอร์ทัลยังใช้กฎ `.student-portal [data-slot='button']` เดิม ชิปยังมนเต็ม (`--radius-chip` default 9999px)
หน้า "ผลสอบของฉัน" ปรับเฉพาะ layout (UI-8) โดยใช้ token สีฟ้าเดิม
