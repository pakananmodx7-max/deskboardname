-- KrunameClass — synthetic test data for the STAGING project only.
--
-- Every name here is invented ("นักเรียนทดสอบ…", "ครูทดสอบ…"). No real
-- student, teacher or school data. Safe to re-run: fixed ids + ON CONFLICT.
--
-- Prerequisites (docs/smart-documents/STAGING_PLAN.md, steps S6–S8):
--   1. migrations 0001–0033 applied to staging
--   2. supabase/staging/01_mark_as_staging.sql run on staging
--   3. test accounts created in Authentication → Users → Add user
--      (Auto Confirm User ticked) with these emails:
--        classn.staging.teacher1@example.com
--        classn.staging.teacher2@example.com
--      (an account that does not exist is simply skipped)
--
-- The first block is supabase/checks/assert_staging.sql: on any database
-- that is not marked as staging (Production included) it raises before a
-- single row is written.

do $$
declare
  v_env jsonb;
begin
  select value into v_env from public.app_settings where key = 'environment';
  if v_env is null or v_env ->> 'name' is distinct from 'staging' then
    raise exception
      'STOP: this is not the staging database (app_settings.environment = %). Nothing was run.',
      coalesce(v_env::text, 'missing');
  end if;
end;
$$;

do $$
declare
  t record;
  v_classroom uuid;
  v_subject uuid;
  v_student uuid;
  i int;
  first_names text[] := array['กานต์','ขวัญ','คณิน','จิรา','ชนา','ณัฐ','ดาว','ธาร','นภา','ปราณ','พิม','ภูมิ','มีนา','รวี','ลินดา','วิน','ศิระ','สายฟ้า','อร','ฮารุ'];
begin
  for t in
    select u.id, u.email, row_number() over (order by u.email) as n
    from auth.users u
    join public.profiles p on p.id = u.id and p.role = 'teacher'
    where u.email in ('classn.staging.teacher1@example.com', 'classn.staging.teacher2@example.com')
  loop
    update public.profiles
      set display_name = coalesce(display_name, 'ครูทดสอบ ' || t.n)
      where id = t.id;

    v_classroom := md5('staging-classroom-' || t.email)::uuid;
    insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester)
    values (v_classroom, t.id, 'ม.' || t.n || '/1 (ทดสอบ)', 'ม.' || t.n, '1', '2569', '2')
    on conflict (id) do nothing;

    v_subject := md5('staging-subject-' || t.email)::uuid;
    insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester)
    values (v_subject, t.id, 'วิชาทดสอบ ' || t.n, 'ท' || (21100 + t.n)::text, '2569', '2')
    on conflict (id) do nothing;

    insert into public.subject_classrooms (subject_id, classroom_id)
    select v_subject, v_classroom
    where not exists (
      select 1 from public.subject_classrooms where subject_id = v_subject and classroom_id = v_classroom
    );

    for i in 1..20 loop
      v_student := md5('staging-student-' || t.email || '-' || i)::uuid;
      insert into public.students (id, student_code, number, first_name, last_name, status, created_by)
      values (
        v_student,
        'T' || t.n || lpad(i::text, 3, '0'),
        i,
        first_names[i],
        'นักเรียนทดสอบ',
        'active',
        t.id
      )
      on conflict (id) do nothing;

      insert into public.classroom_students (classroom_id, student_id)
      select v_classroom, v_student
      where not exists (
        select 1 from public.classroom_students where classroom_id = v_classroom and student_id = v_student
      );
    end loop;

    raise notice 'Seeded synthetic data for %', t.email;
  end loop;
end;
$$;

select p.email, count(distinct c.id) as classrooms, count(distinct s.id) as subjects, count(distinct cs.student_id) as students
from public.profiles p
left join public.classrooms c on c.teacher_id = p.id
left join public.subjects s on s.teacher_id = p.id
left join public.classroom_students cs on cs.classroom_id = c.id
where p.email like 'classn.staging.%@example.com'
group by p.email
order by p.email;
