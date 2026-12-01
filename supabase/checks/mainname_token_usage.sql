-- KrunameClass — READ-ONLY: เมนเนม's input tokens per web question. No prompt text is shown.
-- Run in the SQL Editor.
--
-- How to read the columns (corrected after the first Production run, 2026-12-01):
--   question_chars  the teacher's question + the page context as stored on the job. This is NOT
--                   the prompt the model saw: the worker wraps it in its rules (about 2,400
--                   characters on a first turn, more on later turns in "prompt" history mode),
--                   and the Hermes runtime adds its own system prompt, tool schemas, memory and
--                   the session's earlier turns on top.
--   input_tokens    what the runtime reported for the WHOLE job: the sum over every model call
--                   it made for that question (one call per tool round), not one call.
--   tokens_reported 'no' = the runtime sent no usage; hermes_complete_job (0038) stores that as
--                   0, so a 0 here means "unknown", never "free".
--   tool_calls      counts only tools called through the gateway's job-tool path. The web
--                   assistant's tools run inside the runtime (MCP), so this stays 0 for kind
--                   'assistant' — it does NOT mean no tool was used.
with j as (
  select id, conversation_id, created_at, status, error_code,
         row_number() over (partition by conversation_id order by created_at) as turn,
         char_length(prompt) + octet_length(context::text) as question_chars,
         input_tokens, output_tokens, duration_ms, model
  from public.hermes_jobs
  where kind = 'assistant'
)
select to_char(created_at at time zone 'Asia/Bangkok', 'MM-DD HH24:MI') as at,
       right(conversation_id::text, 6) as chat, turn, status, question_chars,
       case when status = 'succeeded' and coalesce(input_tokens, 0) = 0 and coalesce(output_tokens, 0) = 0 then 'no' else 'yes' end as tokens_reported,
       nullif(input_tokens, 0) as input_tokens, nullif(output_tokens, 0) as output_tokens,
       round(duration_ms / 1000.0, 1) as seconds, model
from j
order by created_at desc
limit 40;
