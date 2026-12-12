-- READ-ONLY. Smart Exam Studio — what the reader measured for the newest scan flagged
-- "สแกนซ้ำ" (duplicate) and for the earlier scan of the same sheet. One SELECT, changes nothing,
-- shows no student name. Run in the Supabase SQL Editor and copy the whole result table.
-- To look at another scan, replace the sub-select in "target" with its id.
with target as (
  select r.* from public.exam_scan_results r where r.problem = 'duplicate' and r.duplicate_of is not null
  order by r.created_at desc limit 1
), firsts as (
  select r.* from public.exam_scan_results r join target t on r.id = t.duplicate_of
), pair as (
  select 'second'::text as which, t.id, t.batch_id, t.sheet_id, t.sheet_page, t.status, t.problem, t.review_count, t.created_at, t.raw, t.answers, t.image_path, t.template_version_id, t.key_version_id, t.set_label, t.student_id, t.preliminary_score from target t
  union all
  select 'first', f.id, f.batch_id, f.sheet_id, f.sheet_page, f.status, f.problem, f.review_count, f.created_at, f.raw, f.answers, f.image_path, f.template_version_id, f.key_version_id, f.set_label, f.student_id, f.preliminary_score from firsts f
), head as (
  select p.which, k.n, k.item, k.val
  from pair p join public.exam_scan_batches b on b.id = p.batch_id
  cross join lateral (values
    (1, 'scan id (first 8) / time', left(p.id::text, 8) || ' / ' || to_char(p.created_at, 'YYYY-MM-DD HH24:MI:SS')),
    (2, 'status / problem / questions for review', p.status || ' / ' || coalesce(p.problem, '-') || ' / ' || p.review_count),
    (3, 'batch ink mode / source', b.ink || ' / ' || b.source),
    (4, 'reader profile / engine / re-read', coalesce(p.raw ->> 'profile', '-') || ' / ' || coalesce(b.engine, '-') || ' / ' || coalesce(p.raw ->> 'reread', 'false')),
    (5, 'quality measured', coalesce(p.raw ->> 'quality', '-')),
    (6, 'corner marks in the photo (px)', coalesce(p.raw ->> 'corners', '-')),
    (7, 'same batch as the other scan', (select (count(distinct x.batch_id) = 1)::text from pair x)),
    (8, 'sheet (first 8) / page / same sheet in both', left(p.sheet_id::text, 8) || ' / ' || coalesce(p.sheet_page::text, '-') || ' / ' || (select (count(distinct x.sheet_id) = 1 and count(distinct coalesce(x.sheet_page, 0)) = 1)::text from pair x)),
    (9, 'same student / template version / key version in both', (select (count(distinct x.student_id) <= 1)::text || ' / ' || (count(distinct x.template_version_id) <= 1)::text || ' / ' || (count(distinct x.key_version_id) <= 1)::text from pair x)),
    (10, 'picture stored / preliminary score present', (p.image_path is not null)::text || ' / ' || (p.preliminary_score is not null)::text),
    (11, 'all scans kept for this sheet page (any status)', (select count(*)::text from public.exam_scan_results x where x.sheet_id = p.sheet_id and x.sheet_page is not distinct from p.sheet_page)),
    (12, 'thresholds stored with the batch', b.profile::text)
  ) as k(n, item, val)
), qs as (
  select p.which, (e ->> 'q')::int as q,
    e ->> 'cls' || coalesce('>' || (e ->> 'detected'), '') || ' conf ' || (e ->> 'conf') || ' ' || (e ->> 'level')
      || ' | fill ' || (select string_agg(v, ' / ' order by o) from jsonb_array_elements_text(e -> 'fill') with ordinality as a(v, o))
      || ' | dark ' || (select string_agg(v, ' / ' order by o) from jsonb_array_elements_text(e -> 'dark') with ordinality as a(v, o))
      || ' | spread ' || (select string_agg(v, '/' order by o) from jsonb_array_elements_text(e -> 'spread') with ordinality as a(v, o))
      || ' | answer ' || coalesce(p.answers ->> (e ->> 'q'), '-') as val,
    coalesce(p.answers ->> (e ->> 'q'), '-') as ans
  from pair p cross join lateral jsonb_array_elements(p.raw -> 'questions') as e
)
select 'A header' as part, h.n, h.item,
  max(h.val) filter (where h.which = 'first') as first_scan, max(h.val) filter (where h.which = 'second') as second_scan
from head h group by h.n, h.item
union all
select 'B question', q.q, 'question ' || q.q || case when max(q.ans) filter (where q.which = 'first') is not distinct from max(q.ans) filter (where q.which = 'second') then '' else '  (ANSWER DIFFERS)' end,
  max(q.val) filter (where q.which = 'first'), max(q.val) filter (where q.which = 'second')
from qs q group by q.q
union all
select 'C template', 1, 'geometry of the template version (JSON) — checksum ' || left(v.geometry_checksum, 12), v.geometry, null
from target t join public.exam_sheet_template_versions v on v.id = t.template_version_id
order by 1, 2;
